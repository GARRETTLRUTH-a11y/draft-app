import { notFound } from "next/navigation";
import { SampleRoom } from "./SampleRoom";

export default function Preview() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <SampleRoom />;
}
