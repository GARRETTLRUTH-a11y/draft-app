import { memberRelease } from "@/lib/genesisRelease";
import { isGenesisPreview } from "@/lib/previewScope";
import LoginForm from "./LoginForm";
import Link from "next/link";
import "@/components/hub/genesis.css";

export function generateMetadata() {
  if (!isGenesisPreview() && !memberRelease()) return {};
  return {
    title: "League sign-in | Genesis Dynasty",
    description: "Sign in to check in for the week and review your picks.",
    robots: { index: false, follow: false },
  };
}

export default function LoginPage() {
  const preview = isGenesisPreview();
  if (!preview && !memberRelease()) return <LoginForm preview={false} />;
  return (
    <div className="genesis genesis-login">
      <Link
        className="genesis-logo"
        href="/"
        aria-label="Genesis Dynasty home"
      />
      <LoginForm preview={preview} genesis />
    </div>
  );
}
