import { createFileRoute } from "@tanstack/react-router";
import { QuizPage } from "@/components/quiz/QuizPage";
import { staticHead } from "@/lib/pageSeo";

// «Какой вы путешественник?» (docs/quiz.md).
export const Route = createFileRoute("/ky/quiz")({
  head: () => staticHead("ky", "quiz", "/quiz"),
  component: () => <QuizPage lang="ky" />,
});
