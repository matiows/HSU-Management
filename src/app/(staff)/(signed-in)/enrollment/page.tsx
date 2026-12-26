import { EnrollmentPage, type EnrollmentSearch } from "./enrollment-page";

export default function NotEnrolledPage({ searchParams }: { searchParams: EnrollmentSearch }) {
  return <EnrollmentPage tab="waiting" searchParams={searchParams} />;
}
