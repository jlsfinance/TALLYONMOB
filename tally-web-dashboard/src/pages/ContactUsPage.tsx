import { Mail, Phone, MapPin, Clock, Send, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import PublicPageLayout from '../components/common/PublicPageLayout';
import { demoInquiry, supportChat } from '../config/publicSales.mjs';
import { APP_INFO } from '../config/appInfo';

const CONTACT_INFO = [
    { icon: Mail, label: 'Support email', value: APP_INFO.supportEmail, href: `mailto:${APP_INFO.supportEmail}` },
    { icon: Phone, label: 'Phone / WhatsApp', value: APP_INFO.supportPhone, href: supportChat },
    { icon: MapPin, label: 'Office address', value: 'Rajasthan, India' },
    { icon: Clock, label: 'Working hours', value: APP_INFO.supportHours },
];

export default function ContactUsPage() {
    const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
    const [sending, setSending] = useState(false);

    const [failed, setFailed] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (sending) return;
        if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
            toast.error('Please fill all required fields');
            return;
        }
        setFailed(false);
        setSending(true);
        try {
            const { supabase } = await import('../lib/insforge');
            const { error } = await supabase.from('email_queue').insert({
                to_email: APP_INFO.supportEmail,
                subject: `[Contact] ${form.subject || 'Website Inquiry'} - ${form.name}`,
                body: `Name: ${form.name}\nEmail: ${form.email}\nSubject: ${form.subject}\n\n${form.message}`,
                status: 'pending',
            });
            if (error) throw error;
            toast.success('Message queued for Syncora support.');
            setForm({ name: '', email: '', subject: '', message: '' });
        } catch {
            setFailed(true);
        } finally {
            setSending(false);
        }
    };

    return (
        <PublicPageLayout
            badge="Contact Syncora"
            title="Contact us"
            description="Questions about the Windows connector, plans or a demo? Email, call or send a message and we will get back within one working day."
            canonicalPath="/contact"
            icon={MessageCircle}
            actions={
                <a className="pf-cta" href={`mailto:${APP_INFO.supportEmail}`}>
                    <Mail size={16} /> Email support
                </a>
            }
        >
            <section className="pf-card">
                <h2>Get in touch</h2>
                <a className="pf-cta" data-inquiry="demo" href={demoInquiry} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={16} /> Ask for a demo on WhatsApp
                </a>
                <div className="pf-contact-list">
                    {CONTACT_INFO.map(({ icon: Icon, label, value, href }) => (
                        <div key={label} className="pf-contact-row">
                            <Icon size={18} />
                            <div>
                                <small>{label}</small>
                                {href ? <a href={href} target="_blank" rel="noopener noreferrer">{value}</a> : <b>{value}</b>}
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            <section className="pf-card">
                <h2>Send a message</h2>
                <form method="post" onSubmit={handleSubmit} className="pf-form">
                    <label>
                        <small>Name *</small>
                        <input disabled={sending} type="text" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Your name" />
                    </label>
                    <label>
                        <small>Email *</small>
                        <input disabled={sending} type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
                    </label>
                    <label>
                        <small>Subject</small>
                        <input disabled={sending} type="text" value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} placeholder="How can we help?" />
                    </label>
                    <label>
                        <small>Message *</small>
                        <textarea disabled={sending} rows={5} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} placeholder="Tell us more..." />
                    </label>
                    <button type="submit" disabled={sending} className="pf-cta">
                        <Send size={16} /> {sending ? 'Sending…' : 'Send message'}
                    </button>
                    {failed && <div role="alert">
                        <p>We couldn’t confirm delivery. Your message is still here. Retry or open an email draft and send it from your email app.</p>
                        <a className="pf-cta" href={`mailto:${APP_INFO.supportEmail}?subject=${encodeURIComponent(form.subject || 'Syncora inquiry')}&body=${encodeURIComponent(form.name + '\n' + form.email + '\n\n' + form.message)}`}>
                            Open email draft
                        </a>{' '}
                        <a href={supportChat} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>
                    </div>}
                </form>
            </section>

            <section className="pf-card">
                <h2>What to include in your message</h2>
                <p>Support answers faster when the first message already has the details needed to reproduce the problem. Include the email or phone number registered with Syncora, the company name you were viewing, the feature involved (connector, sync, login, ledger, reports or payment) and the exact text of any error.</p>
                <p>For a sync question, also note the last successful sync time and the connector version shown on the Windows PC. For a payment question, include the payment reference and the date. Screenshots help, but leave passwords, access tokens and unrelated customer names out of them.</p>
            </section>

            <section className="pf-card">
                <h2>What happens next</h2>
                <p>Messages are read in the order they arrive during the support window, Monday to Saturday, 10:00 AM to 7:00 PM IST. Most questions about setup, login and the connector are answered the same working day. A question that needs a check in the backend or a payment record can take longer, and you will be told what is being checked instead of waiting without an answer.</p>
                <p>For a demo, mention the type of business and how many Tally companies you want to connect, so the call can go straight to the setup you actually need. For refunds and account deletion, say so in the first line so the request is routed without extra back-and-forth.</p>
            </section>
            <section className="pf-card">
                <h2>Need help before your first sync?</h2>
                <p>Follow the <a href="/guides/tallyprime-setup">TallyPrime setup guide</a> or check the <a href="/guides/tally-sync-troubleshooting">sync troubleshooting steps</a>. If you contact support, include the connector version and the time of the last successful sync. Hide customer names and balances in screenshots.</p>
            </section>
        </PublicPageLayout>
    );
}
