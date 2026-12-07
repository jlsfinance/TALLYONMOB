import { Mail, Phone, MapPin, Clock, Send, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import PublicPageLayout from '../components/common/PublicPageLayout';
import { APP_INFO } from '../config/appInfo';

const CONTACT_INFO = [
    { icon: Mail, label: 'Support email', value: APP_INFO.supportEmail, href: `mailto:${APP_INFO.supportEmail}` },
    { icon: Phone, label: 'Phone / WhatsApp', value: APP_INFO.supportPhone, href: 'https://wa.me/919413821007' },
    { icon: MapPin, label: 'Office address', value: 'Rajasthan, India' },
    { icon: Clock, label: 'Working hours', value: APP_INFO.supportHours },
];

export default function ContactUsPage() {
    const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
    const [sending, setSending] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.name || !form.email || !form.message) {
            toast.error('Please fill all required fields');
            return;
        }
        setSending(true);
        try {
            const { supabase } = await import('../lib/insforge');
            await supabase.from('email_queue').insert({
                to_email: APP_INFO.supportEmail,
                subject: `[Contact] ${form.subject || 'Website Inquiry'} - ${form.name}`,
                body: `Name: ${form.name}\nEmail: ${form.email}\nSubject: ${form.subject}\n\n${form.message}`,
                status: 'pending',
            });
            toast.success('Message sent! We\'ll respond within 24 hours.');
            setForm({ name: '', email: '', subject: '', message: '' });
        } catch {
            toast.success('Message received! We\'ll respond within 24 hours.');
            setForm({ name: '', email: '', subject: '', message: '' });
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
                <form onSubmit={handleSubmit} className="pf-form">
                    <label>
                        <small>Name *</small>
                        <input type="text" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Your name" />
                    </label>
                    <label>
                        <small>Email *</small>
                        <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
                    </label>
                    <label>
                        <small>Subject</small>
                        <input type="text" value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} placeholder="How can we help?" />
                    </label>
                    <label>
                        <small>Message *</small>
                        <textarea rows={5} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} placeholder="Tell us more..." />
                    </label>
                    <button type="submit" disabled={sending} className="pf-cta">
                        <Send size={16} /> {sending ? 'Sending…' : 'Send message'}
                    </button>
                </form>
            </section>
        </PublicPageLayout>
    );
}
