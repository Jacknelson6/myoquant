import { LandingPage } from '@/components/landing/landing-page';
import { EXERCISE_DATABASE } from '@/lib/exercises';

export default function Page() {
  return <LandingPage exerciseCount={EXERCISE_DATABASE.length} />;
}
