import { Config } from "@remotion/cli/config";

// H.264 for phones and social apps: crf 18, yuv420p; AAC when there is music.
Config.setVideoImageFormat("jpeg");
Config.setCodec("h264");
Config.setCrf(18);
Config.setPixelFormat("yuv420p");
Config.setConcurrency(null);
Config.setOverwriteOutput(true);
// The container has no network for Remotion's own Chrome: use the installed one.
if (process.env["REMOTION_BROWSER"]) Config.setBrowserExecutable(process.env["REMOTION_BROWSER"]);
Config.setChromiumOpenGlRenderer("angle");
