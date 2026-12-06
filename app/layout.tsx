import "./globals.css";
export const metadata = { title: "QuizTaker", description: "Secure AI-evaluated quizzes" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
