const nodemailer = require('nodemailer');

class MailService {
    constructor() {
        this.transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: process.env.MAIL_USER,
                pass: process.env.MAIL_PASS
            }
        });
    }

    async sendContactMail({ name, email, subject, message }) {
        const mailOptions = {
            from: process.env.MAIL_USER,
            to: process.env.MAIL_USER,
            replyTo: email,
            subject: `TallyLink Contact: ${subject || 'New Message'} from ${name}`,
            text: `
                New Contact Form Submission:
                
                Name: ${name}
                Email: ${email}
                Subject: ${subject}
                
                Message:
                ${message}
            `
        };

        return this.transporter.sendMail(mailOptions);
    }
}

module.exports = new MailService();
