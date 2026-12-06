import Link from "next/link";
import { CONTACT_EMAIL, LegalPage, Section } from "@/components/legal-page";

export const metadata = { title: "Terms | Myoquant" };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      intro={<p>These terms cover your use of Myoquant at myoquant.com. By using the app you agree to them.</p>}
    >
      <Section title="The service">
        <p>
          Myoquant plans and coaches hypertrophy training. It is free, with no paid plan. The source code is open and
          published on GitHub under the MIT license.
        </p>
      </Section>

      <Section title="Training is at your own risk">
        <p>
          Myoquant gives general training guidance, not medical advice. Check with a doctor before starting a new program,
          stop if something hurts, and use your own judgment about every set. Recovery data from a wearable is one input
          and can be wrong; you can always ignore it.
        </p>
      </Section>

      <Section title="Your account and data">
        <ul>
          <li>You are responsible for keeping your sign-in secure.</li>
          <li>Your training data is yours. You can export or delete it at any time from Settings.</li>
          <li>How we handle your data, including wearable data, is described in our <Link href="/privacy" className="text-accent-text underline underline-offset-2">privacy policy</Link>.</li>
        </ul>
      </Section>

      <Section title="Connected services">
        <p>
          You can connect Oura and AI assistants such as Claude or ChatGPT. Those services have their own terms. Myoquant
          is not affiliated with or endorsed by Oura. Oura data is used only to adjust your own training, is never sent to
          any AI system, and the feature is free.
        </p>
      </Section>

      <Section title="Acceptable use">
        <p>Do not misuse the service: no attempts to access other people&apos;s data, overload the service or break its security.</p>
      </Section>

      <Section title="No warranty">
        <p>
          Myoquant is provided as is, without warranties of any kind. To the extent the law allows, we are not liable for
          any injury, loss or damage from using it.
        </p>
      </Section>

      <Section title="Changes and contact">
        <p>
          We may update these terms and will note the date at the top. Questions: <a href={`mailto:${CONTACT_EMAIL}`} className="text-accent-text underline underline-offset-2">{CONTACT_EMAIL}</a>.
        </p>
      </Section>
    </LegalPage>
  );
}
