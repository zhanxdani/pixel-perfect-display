import { createFileRoute } from "@tanstack/react-router";
import { QuizPage } from "@/components/quiz/QuizPage";
import { staticHead } from "@/lib/pageSeo";

// «Какой вы путешественник?» (docs/quiz.md).
export const Route = createFileRoute("/quiz")({
  head: () => staticHead("ru", "quiz", "/quiz"),
  component: () => <QuizPage lang="ru" />,
});
