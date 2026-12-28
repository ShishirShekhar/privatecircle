import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { CreateGroupForm } from "@/components/create-group-form";

export default async function NewGroupPage() {
  if (!(await getSession())) redirect("/");
  return <main className="form-page"><a href="/dashboard" className="back-link">← Back to circles</a><span className="eyebrow">Start a circle</span><h1>Create a group</h1><p className="form-intro">Choose a name and timezone. Your group gets its own daily access code.</p><CreateGroupForm /></main>;
}
