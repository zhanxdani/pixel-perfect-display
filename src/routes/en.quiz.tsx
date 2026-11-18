import { createFileRoute } from "@tanstack/react-router";
import { QuizPage } from "@/components/quiz/QuizPage";
import { staticHead } from "@/lib/pageSeo";

// «Какой вы путешественник?» (docs/quiz.md).
export const Route = createFileRoute("/en/quiz")({
  head: () => staticHead("en", "quiz", "/quiz"),
  component: () => <QuizPage lang="en" />,
});
