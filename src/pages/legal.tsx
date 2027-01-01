import type { ReactNode } from 'react';
import { LegalFooter } from '../components/LegalFooter';
import {
  LEGAL_CONTACT_EMAIL,
  LEGAL_LAST_UPDATED,
  PRIVACY_LAST_UPDATED,
  LEGAL_LOCATION,
  LEGAL_OPERATOR,
  homebookRootHref,
  legalStaticHref,
} from '../lib/legal';

function backToHomebook() {
  if (window.opener) {
    window.close();
    return;
  }
  window.location.assign(homebookRootHref());
}

function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="onboard onboard-flow legal-page">
      <article className="onboard-card v3-flow-page legal-article" data-testid={title === 'Privacy Policy' ? 'privacy-page' : 'terms-page'}>
        <p className="kicker">Homebook</p>
        <h1 className="v3-title">{title}</h1>
        <p className="muted">Last updated: {title === 'Privacy Policy' ? PRIVACY_LAST_UPDATED : LEGAL_LAST_UPDATED}</p>
        {children}
        <p>
          <button type="button" className="demo-link" data-testid="legal-back" onClick={backToHomebook}>
            Back to Homebook
          </button>
        </p>
        <LegalFooter />
      </article>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy">
      <p>
        This Privacy Policy describes how Homebook collects, uses, and shares information.
        Homebook is operated by {LEGAL_OPERATOR}, a sole proprietor in {LEGAL_LOCATION}.
        Contact: <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>.
      </p>

      <h2>Information we collect</h2>
      <p>Homebook stores the information you and the people you invite enter to run a home:</p>
      <ul>
        <li>Account email address and phone number, including numbers used for sign-in codes.</li>
        <li>Passkey sign-in: Supabase stores the passkey public key, credential id, name, and usage dates. Face ID, Touch ID, and other biometric data never leave the device.</li>
        <li>Home details such as the home name, address, contact phone, photos, notes, room guides, emergency shutoff notes, and vault items you choose to save (for example door, lockbox, Wi-Fi, or alarm details).</li>
        <li>Providers and other people connected to a home, including names, trades, phone numbers, emails, invite status, and membership role.</li>
        <li>Schedules, visits, appointment and event requests, tasks, messages, voice notes, receipts, invoices, and payment handles you enter.</li>
        <li>Feedback you send through the app, and technical records needed to sign you in, prevent abuse, and keep the service working.</li>
      </ul>
      <p>
        Some of this information stays on your device in local storage so the app can open offline.
        Signed-in homes sync to our hosted database.
      </p>

      <h2>How we use information</h2>
      <p>
        We use this information to create and secure accounts, open the right home for each owner or provider,
        send one-time sign-in codes, send sign-in and invitation emails, store the home packet,
        and respond to support or deletion requests. Phone invites and appointment confirmations are sent
        by the user from their own WhatsApp or Messages app, which the sender opens.
      </p>

      <h2>Processors</h2>
      <p>Homebook uses these service providers to operate the app:</p>
      <ul>
        <li><strong>Supabase</strong> hosts authentication, the database, file storage, and server functions.</li>
        <li><strong>Pingram</strong> sends SMS one-time sign-in codes.</li>
        <li><strong>Google Gmail</strong> sends sign-in and invitation emails through the configured SMTP server.</li>
        <li><strong>OpenStreetMap</strong> receives addresses typed into address suggestions and serves the provider map tiles.</li>
        <li><strong>GitHub Pages</strong> hosts the public Homebook website.</li>
      </ul>
      <p>
        These providers process information only to provide their service to Homebook.
        We do not sell personal information.
      </p>

      <h2>SMS and mobile numbers</h2>
      <p>
        Homebook texts one-time sign-in codes through Pingram. Message frequency varies.
        Message and data rates may apply. Reply STOP to opt out and HELP for help.
        Invitation and appointment messages are sent by the user from their own WhatsApp or Messages app.
      </p>
      <p>
        Mobile numbers and SMS opt-in consent are not sold or shared with third parties or affiliates
        for marketing or promotional purposes. We share a mobile number with Pingram only
        to deliver the sign-in code you requested.
      </p>

      <h2>Retention</h2>
      <p>
        We keep account, home, invite, schedule, task, and message records for as long as the account
        or home remains in Homebook and as needed to provide the service. Invitation links expire.
        Short-lived sign-in and rate-limit records are kept only as long as needed for security.
        Signing out clears most Homebook data stored on that device, but locally saved feedback is kept.
        Records marked deleted stay in the database as deleted records.
      </p>

      <h2>Deletion requests</h2>
      <p>
        To request deletion of your Homebook account or personal information, email{' '}
        <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a> from the address on the account
        or include the phone number on the account. We will delete or de-identify the information we control,
        except limited records we must keep for security, fraud prevention, or legal obligations.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about this policy: <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>.
        Homebook, {LEGAL_OPERATOR}, {LEGAL_LOCATION}.
      </p>
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout title="Terms of Service">
      <p>
        These Terms of Service govern use of Homebook, a prototype home-management app operated by{' '}
        {LEGAL_OPERATOR} in {LEGAL_LOCATION}. By creating an account, signing in, or using Homebook, you agree to these terms.
        Contact: <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>.
      </p>

      <h2>The service</h2>
      <p>
        Homebook lets owners keep home notes, providers, schedules, and tasks, and lets invited owners and providers
        see the information shared with them. Homebook is a prototype. Features may change, and availability is not guaranteed.
      </p>

      <h2>SMS terms</h2>
      <p>
        The program name is <strong>Homebook</strong>. Homebook sends one-time sign-in codes by text.
        Message frequency varies. Message and data rates may apply.
        Reply <strong>STOP</strong> to opt out and <strong>HELP</strong> for help.
        Contact <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a> for support.
        Carriers are not liable for delayed or undelivered messages.
      </p>
      <p>
        Invitation and appointment messages are sent by the user from their own WhatsApp or Messages app.
        Consent to receive Homebook sign-in codes is not a condition of buying any goods. You can still use email sign-in
        where the app offers it. See the{' '}
        <a href={legalStaticHref('privacy')} target="_blank" rel="noopener noreferrer">Privacy Policy</a>
        {' '}for how mobile numbers are handled.
      </p>

      <h2>Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Use Homebook for unlawful, harmful, or fraudulent activity.</li>
        <li>Access a home, account, or message thread you are not invited to use.</li>
        <li>Upload malware, attempt to disrupt the service, or probe other users’ data.</li>
        <li>Send texts or invites to people who have not agreed to receive them, or use Homebook to spam.</li>
        <li>Misrepresent your identity or interfere with another person’s use of a home.</li>
      </ul>

      <h2>Accounts and termination</h2>
      <p>
        You are responsible for the activity on your account and for keeping sign-in access secure.
        You may stop using Homebook at any time and may request deletion by emailing {LEGAL_CONTACT_EMAIL}.
        We may suspend or end access if you violate these terms, if we must do so for security or legal reasons,
        or if we discontinue the prototype.
      </p>

      <h2>No warranty</h2>
      <p>
        Homebook is provided “as is” and “as available.” To the fullest extent permitted by law, we disclaim
        all warranties, express or implied, including merchantability, fitness for a particular purpose, and non-infringement.
        Home notes, codes, schedules, and messages may be incomplete or out of date. You are responsible for verifying
        access details and visit information before relying on them.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent permitted by law, {LEGAL_OPERATOR} and Homebook are not liable for indirect, incidental,
        special, consequential, or punitive damages, or for lost profits, lost data, or substitute services, arising
        from your use of Homebook. Our total liability for any claim relating to the service is limited to fifty U.S. dollars
        or the amount you paid to use Homebook in the twelve months before the claim, whichever is greater.
      </p>

      <h2>Governing law</h2>
      <p>
        These terms are governed by the laws of the State of New York, without regard to conflict-of-law rules.
        Courts located in New York, New York have exclusive jurisdiction over disputes arising from these terms or the service,
        except where applicable law requires otherwise.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms. The “Last updated” date shows the current version. Continued use after an update means you accept the revised terms.
      </p>

      <h2>Contact</h2>
      <p>
        <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
        {' · '}
        {LEGAL_OPERATOR}, {LEGAL_LOCATION}.
      </p>
    </LegalLayout>
  );
}
