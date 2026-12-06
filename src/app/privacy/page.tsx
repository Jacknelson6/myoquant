import Link from "next/link";
import { CONTACT_EMAIL, LegalPage, Section } from "@/components/legal-page";

export const metadata = { title: "Privacy policy | Myoquant" };

// Written to cover the Oura API agreement 5(c): what is collected, stored, used, disclosed, shared, retained and
// deleted, in plain words. Keep it true to the code: if a data flow changes, change this page in the same PR.
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={
        <p>
          Myoquant is a free hypertrophy training app. This page explains what we collect, why, where it is kept, who
          else sees it and how to delete it. We collect as little as the app needs, we never sell your data and we never
          use it for advertising.
        </p>
      }
    >
      <Section title="What we collect">
        <ul>
          <li><strong>Account:</strong> your email address and sign-in details, if you create an account. You can also use Myoquant without one; then your training data stays on your device.</li>
          <li><strong>Training data:</strong> your profile (name, training age, goal, diet phase, weight unit, volume landmarks), plans, workouts, sets, weights, reps, soreness check-ins, notes and settings.</li>
          <li><strong>Wearable data, only if you connect Oura:</strong> see the next section.</li>
        </ul>
        <p>We do not use advertising trackers or sell analytics about you.</p>
      </Section>

      <Section title="Oura and other wearable data">
        <p>
          If you choose to connect Oura, you approve access on Oura&apos;s own page. Myoquant never sees your Oura
          password. We then read, once a day or when you open the app, a small daily summary:
        </p>
        <ul>
          <li>your daily readiness score and its contributor scores (HRV balance, resting heart rate, sleep balance, previous day activity)</li>
          <li>sleep time</li>
          <li>overnight average heart rate variability (HRV)</li>
          <li>lowest resting heart rate</li>
          <li>body temperature deviation</li>
        </ul>
        <p>
          We do not read heart rate streams, workouts, location, tags or any other Oura data, and we never store the raw
          responses from Oura.
        </p>
        <p>
          <strong>Why:</strong> to adjust your training on days you recovered poorly. Recovery data can only make your
          training easier: on a low day the coach keeps your weights where they were instead of adding load. It never
          adds sets, weight or reps. You can ignore it for one workout, switch its influence off in Settings while
          staying connected, or disconnect.
        </p>
        <p>
          <strong>Storage and retention:</strong> the daily summary is stored on Myoquant&apos;s servers (Supabase) for
          at most 60 days and older days are deleted automatically. Oura access tokens are kept only on the server,
          encrypted, and are never sent to your phone. Each workout you log keeps a small note of the recovery level it
          was coached with (for example &quot;low&quot;, with the score and sleep time), so your training log can explain
          why a weight was held. That note is part of your training history and is deleted with it.
        </p>
        <p>
          <strong>What we never do with it:</strong> we never sell, rent or share your wearable data, never show it to
          other people, never use it for advertising or marketing, and never send it to any AI system. That includes the
          AI weekly review, the AI connector for Claude or ChatGPT, and every AI model provider. It is never used to
          train any model. Wearable features are free, and always will be.
        </p>
      </Section>

      <Section title="How we use your data">
        <ul>
          <li>To run the app: plan your training, set targets, sync between your devices and keep backups.</li>
          <li>To adjust training to how you recover, as described above.</li>
          <li>To send account emails you ask for, such as sign-in links and password resets.</li>
        </ul>
      </Section>

      <Section title="Who else processes it">
        <p>We use a few service providers to run Myoquant. They process data only on our behalf:</p>
        <ul>
          <li><strong>Supabase:</strong> database, sign-in and server functions. Your account, training data and wearable data are stored here.</li>
          <li><strong>Cloudflare:</strong> hosts the website and app.</li>
          <li><strong>Oura:</strong> only if you connect it, as the source of your wearable data.</li>
          <li>
            <strong>AI model providers, only for features you use:</strong> the AI weekly review sends a summary of that
            week&apos;s training (sets, reps, trends and coach reasons) to a model provider through OpenRouter, and the
            workout note check sends the note text and the muscles trained. Wearable data is removed before anything is
            sent. If you connect Claude or ChatGPT to Myoquant, they read your training data at your request; wearable
            data is removed from everything they can read.
          </li>
        </ul>
        <p>We do not otherwise disclose your data, except where the law requires it.</p>
      </Section>

      <Section title="Disconnecting and deleting">
        <ul>
          <li><strong>Disconnect Oura</strong> in Settings: we revoke our access at Oura and immediately delete the tokens and every stored daily reading.</li>
          <li><strong>Delete my data</strong> in Settings: we immediately delete your training data, profile, settings, plan share links, AI app change history, wearable connection, tokens and readings from our servers and your device. Connected AI apps stay connected until you revoke them.</li>
          <li>You can also email us to delete your data. We complete every deletion request within 72 hours.</li>
          <li>Removing Myoquant inside the Oura app also stops our access. We then stop using any stored data, and Disconnect deletes it.</li>
        </ul>
      </Section>

      <Section title="Security">
        <p>
          Data is sent over encrypted connections. Each person can read only their own data, enforced in the database.
          Wearable tokens are encrypted at rest and only our server can read them.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can see, export, correct and delete your data at any time from Settings. Wearable data is health data, so
          we only read it with your explicit consent, which you give on the connect screen and can withdraw by
          disconnecting.
        </p>
      </Section>

      <Section title="Changes and contact">
        <p>
          If this policy changes in a way that affects how your data is used, we will say so in the app before the change
          applies. Questions or requests: <a href={`mailto:${CONTACT_EMAIL}`} className="text-accent-text underline underline-offset-2">{CONTACT_EMAIL}</a>.
          See also our <Link href="/terms" className="text-accent-text underline underline-offset-2">terms</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
