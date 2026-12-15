// Use only public prompts here, never account, ledger or invoice data.
export const signupPath = '/login?mode=signup'
export const supportChat = 'https://wa.me/919413821007'
export function inquiryUrl(topic) {
    return supportChat + '?text=' + encodeURIComponent('Hi Syncora, ' + topic)
}
export const demoInquiry = inquiryUrl('could you show me how to check my Tally ledgers and stock on mobile?')
export const pricingInquiry = inquiryUrl('I use Tally. Could you help me choose a Syncora plan and get started?')
