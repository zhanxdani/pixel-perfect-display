package com.tourricon.app.core

import android.net.Uri
import com.tourricon.app.core.backend.AuthApi
import com.tourricon.app.core.backend.AuthRejected
import com.tourricon.app.core.backend.Backend
import com.tourricon.app.core.backend.DatabaseError
import com.tourricon.app.core.backend.GoogleSignIn
import com.tourricon.app.core.backend.Session
import com.tourricon.app.core.backend.SessionStore
import com.tourricon.app.core.backend.SessionStore.WebAnswer
import com.tourricon.app.core.backend.SessionUser
import com.tourricon.app.core.backend.SessionVault
import com.tourricon.app.core.backend.backendHttp
import com.tourricon.app.core.web.WebBridge
import com.tourricon.app.core.web.WebHost
import java.io.IOException
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.SocketEffect
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

class MemoryVault(private var session: Session? = null) : SessionVault {
    private val ids = mutableListOf<String>()
    override fun read() = session
    override fun write(session: Session?) {
        this.session = session
    }
    override fun ended() = ids.toList()
    override fun rememberEnded(sessionId: String) {
        ids += sessionId
    }
}

/** Who is signed in, against a stand-in for Supabase Auth. */
@RunWith(RobolectricTestRunner::class)
class SessionStoreTest {
    private val server = MockWebServer()
    private val now = 1_800_000_000L

    @Before fun start() = server.start()

    @After fun stop() = server.close()

    private val url get() = server.url("/").toString().trimEnd('/')

    private fun token(sessionId: String, expiresAt: Long = now + 3600): String {
        val claims = """{"session_id":"$sessionId","exp":$expiresAt}"""
        return "h." + Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toByteArray()) + ".s"
    }

    private fun session(id: String, expiresAt: Long = now + 3600, refresh: String = "r-$id") =
        Session(token(id, expiresAt), refresh, expiresAt = expiresAt, user = SessionUser("user-1", "a@b.kg"))

    private fun store(vault: SessionVault = MemoryVault()) =
        SessionStore(AuthApi(backendHttp(), url, "key"), vault, CoroutineScope(Dispatchers.IO)) { now }

    private fun answers(status: Int, body: String) = server.enqueue(MockResponse(code = status, body = body))

    private fun gives(id: String, expiresAt: Long = now + 3600) =
        answers(200, Json.encodeToString(session(id, expiresAt, refresh = "next-$id")))

    private fun hangsUp() = server.enqueue(MockResponse.Builder().onRequestStart(SocketEffect.ShutdownConnection).build())

    private fun asked() = server.takeRequest(2, TimeUnit.SECONDS)!!

    @Test fun signInWithPassword() = runBlocking {
        val vault = MemoryVault()
        val store = store(vault)
        gives("one")
        store.signIn("  a@b.kg ", "secret")
        assertEquals("user-1", store.session.value?.user?.id)
        assertEquals(store.session.value, vault.read())
        val request = asked()
        assertEquals("/auth/v1/token?grant_type=password", request.target)
        assertEquals("""{"email":"a@b.kg","password":"secret"}""", request.body?.utf8())
        assertEquals("key", request.headers["apikey"])
    }

    @Test fun aRefusedSignInSaysWhy() = runBlocking {
        val store = store()
        answers(400, """{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}""")
        try {
            store.signIn("a@b.kg", "x")
            fail()
        } catch (e: AuthRejected) {
            assertEquals("invalid_credentials", e.code)
        }
        assertFalse(store.isSignedIn)
    }

    @Test fun anExpiredTokenIsRenewedOnceForEveryoneWhoWaits() = runBlocking {
        val vault = MemoryVault(session("one", now - 10))
        val store = store(vault)
        gives("one")
        val sessions = List(8) { async(Dispatchers.IO) { store.fresh() } }.awaitAll()
        assertEquals(1, server.requestCount)
        assertEquals(setOf("next-one"), sessions.map { it?.refreshToken }.toSet())
        assertEquals("next-one", vault.read()?.refreshToken)
    }

    @Test fun withoutANetworkThePersonStaysSignedIn() = runBlocking {
        val vault = MemoryVault(session("one", now - 86_400))
        val store = store(vault)
        repeat(4) { hangsUp() }
        assertTrue(runCatching { store.fresh() }.exceptionOrNull() is IOException)
        // A page of a hotel's Wi-Fi in place of the server, a limit, a failure of the server.
        answers(403, "<html>Log in to Wi-Fi</html>")
        answers(200, "<html>Log in to Wi-Fi</html>")
        answers(429, """{"code":429,"error_code":"over_request_rate_limit"}""")
        answers(500, """{"code":500,"error_code":"unexpected_failure"}""")
        repeat(8) { runCatching { store.fresh() }.onSuccess { fail("$it") } }
        assertTrue(store.isSignedIn)
        assertEquals("r-one", vault.read()?.refreshToken)
    }

    @Test fun aSessionTheServerEndedIsOver() = runBlocking {
        val vault = MemoryVault(session("one", now - 10))
        val store = store(vault)
        answers(400, """{"code":400,"error_code":"refresh_token_not_found"}""")
        assertNull(store.fresh())
        assertFalse(store.isSignedIn)
        assertNull(vault.read())
    }

    @Test fun signingOutTellsTheServerAfterTheSectionsWork() = runBlocking {
        val store = store(MemoryVault(session("one")))
        var signedInMeanwhile = false
        store.onSignOut { signedInMeanwhile = store.isSignedIn }
        store.onSignOut { throw IOException() }
        answers(204, "")
        store.signOut()
        assertTrue(signedInMeanwhile)
        assertFalse(store.isSignedIn)
        assertEquals("/auth/v1/logout?scope=local", asked().target)
    }

    @Test fun aPageAsksWhoIsSignedIn() = runBlocking {
        // Both have nobody.
        assertEquals(WebAnswer.Same, store().sync(null, null))
        val store = store(MemoryVault(session("one")))
        assertEquals(WebAnswer.Same, store.sync(token("one"), "x"))
        assertEquals(WebAnswer.Use(session("one")), store.sync(null, null))
        assertEquals(WebAnswer.Use(session("one")), store.sync(token("other"), "x"))
    }

    @Test fun aSignInMadeOnAPageBecomesTheApps() = runBlocking {
        val store = store()
        answers(200, """{"id":"user-7","email":null}""")
        assertEquals(WebAnswer.Adopted, store.sync(token("web"), "r-web"))
        assertEquals("user-7", store.session.value?.user?.id)
        assertEquals("r-web", store.session.value?.refreshToken)
        assertEquals("Bearer ${token("web")}", asked().headers["Authorization"])
    }

    @Test fun aSessionThatIsOverIsNotBroughtBackByAPage() = runBlocking {
        val store = store(MemoryVault(session("one")))
        answers(204, "")
        store.signOut()
        assertEquals(WebAnswer.SignedOut, store.sync(token("one"), "r-one"))
        // A page with the placeholder had its session from the app.
        assertEquals(WebAnswer.SignedOut, store.sync(token("two"), SessionStore.REFRESH_PLACEHOLDER))
        repeat(4) { hangsUp() }
        assertEquals(WebAnswer.Later, store.sync(token("three"), "r"))
    }

    @Test fun theSitesOwnSignOutEndsOnlyItsSession() = runBlocking {
        val store = store(MemoryVault(session("one")))
        store.webSignedOut("old")
        store.webSignedOut(null)
        assertTrue(store.isSignedIn)
        store.webSignedOut("one")
        assertFalse(store.isSignedIn)
    }

    // The bridge with the site's pages

    private class Host : WebHost {
        val calls = mutableListOf<String>()
        override fun closeScreen() = true.also { calls += "close" }
        override fun googleSignIn(url: String) { calls += "google $url" }
        override fun share(title: String?, text: String?, url: String?) { calls += "share $url" }
    }

    @Test fun thePageGetsTheAccessTokenAndNeverTheRefreshToken() = runBlocking {
        val bridge = WebBridge(store(MemoryVault(session("one"))), Host())
        for (question in listOf("""{"type":"sessionSync"}""", """{"type":"sessionRefresh"}""")) {
            val text = bridge.answer("""{"id":1,"body":$question}""")!!
            val value = Json.parseToJsonElement(text).jsonObject.getValue("value").jsonObject
            val given = value["session"]?.jsonObject ?: value
            assertEquals(token("one"), given.getValue("access_token").jsonPrimitive.content)
            assertEquals(SessionStore.REFRESH_PLACEHOLDER, given.getValue("refresh_token").jsonPrimitive.content)
            assertFalse(text, "r-one" in text)
        }
    }

    @Test fun thePagesOtherQuestions() = runBlocking {
        val host = Host()
        val bridge = WebBridge(store(), host)
        assertEquals("""{"id":1,"value":{"status":"same"}}""", bridge.answer("""{"id":1,"body":{"type":"sessionSync"}}"""))
        assertEquals("""{"id":2,"value":null}""", bridge.answer("""{"id":2,"body":{"type":"sessionRefresh"}}"""))
        assertEquals("""{"id":3,"value":true}""", bridge.answer("""{"id":3,"body":{"type":"back"}}"""))
        assertEquals("""{"id":4,"error":"unknown"}""", bridge.answer("""{"id":4,"body":{"type":"other"}}"""))
        assertEquals("""{"id":5,"error":"unknown"}""", bridge.answer("""{"id":5}"""))
        assertNull(bridge.answer("not json"))
        assertNull(bridge.answer("""{"body":{"type":"back"}}"""))
        assertEquals(listOf("close"), host.calls)
        // No network to renew the session: the page is told to come back later.
        val offline = WebBridge(store(MemoryVault(session("one", now - 10))), host)
        repeat(4) { hangsUp() }
        assertEquals("""{"id":6,"error":"offline"}""", offline.answer("""{"id":6,"body":{"type":"sessionRefresh"}}"""))
    }

    // The database

    @Test fun theDatabaseIsCalledAsTheSignedInPerson() = runBlocking {
        val backend = Backend(backendHttp(), url, "key", store(MemoryVault(session("one"))))
        answers(200, "\"org-1\"")
        assertEquals("org-1", backend.rpc<String?>("current_organizer_id"))
        val request = asked()
        assertEquals("/rest/v1/rpc/current_organizer_id", request.target)
        assertEquals("Bearer ${token("one")}", request.headers["Authorization"])
        answers(200, "null")
        assertNull(backend.rpc<String?>("current_organizer_id"))
        answers(204, "")
        backend.rpc<Unit>("nothing")
    }

    @Test fun aGuestSendsNoTokenAndHearsTheDatabasesNo() = runBlocking {
        val backend = Backend(backendHttp(), url, "key", store())
        answers(404, """{"code":"PGRST202","message":"Could not find the function"}""")
        try {
            backend.rpc<String>("missing")
            fail()
        } catch (e: DatabaseError) {
            assertTrue(e.isMissingFunction)
        }
        assertNull(asked().headers["Authorization"])
        answers(502, "<html>")
        assertTrue(runCatching { backend.rpc<String>("x") }.exceptionOrNull() is IOException)
    }

    // Google

    @Test fun googlesAnswerIsTakenOnlyForItsRequest() {
        val request = GoogleSignIn.Request()
        val url = request.url
        assertTrue(GoogleSignIn.accepts(url))
        assertEquals("https://tourricon.com/auth/google", url.getQueryParameter("redirect_uri"))
        val hashed = MessageDigest.getInstance("SHA-256").digest(request.nonce.toByteArray()).joinToString("") { "%02x".format(it) }
        assertEquals(hashed, url.getQueryParameter("nonce"))
        val state = url.getQueryParameter("state")
        val back = "https://tourricon.com/auth/google"
        assertEquals("abc.d", request.idToken(Uri.parse("$back#state=$state&id_token=abc.d")))
        assertNull(request.idToken(Uri.parse("$back#state=other&id_token=abc.d")))
        assertNull(request.idToken(Uri.parse("$back#state=$state&error=access_denied")))
        assertNull(request.idToken(Uri.parse(back)))
    }

    @Test fun aPageCannotOpenAnotherAddressAsGoogles() {
        for (url in listOf(
            "https://evil.example/?redirect_uri=https://tourricon.com/auth/google",
            "https://accounts.google.com/?redirect_uri=https://evil.example/",
            "https://accounts.google.com/?redirect_uri=https://tourricon.com/auth/google&redirect_uri=https://evil.example/",
            "http://accounts.google.com/?redirect_uri=https://tourricon.com/auth/google",
            "https://accounts.google.com/",
            "",
        )) assertFalse(url, GoogleSignIn.accepts(Uri.parse(url)))
    }
}
