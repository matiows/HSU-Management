import { EnrollmentPage, type EnrollmentSearch } from "../enrollment-page";

export default function EnrolledPage({ searchParams }: { searchParams: EnrollmentSearch }) {
  return <EnrollmentPage tab="enrolled" searchParams={searchParams} />;
}
