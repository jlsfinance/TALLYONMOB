// Contact data only. Never use this value as proof of phone ownership.
export function contactMobile(value) {
    const input = value.trim();
    if (!input) return '';
    if (!/^\+?[\d ()-]+$/.test(input)) return null;
    const number = input.replace(/[ ()-]/g, '');
    if (/^(?:0|91|\+91)?[6-9]\d{9}$/.test(number)) return '+91' + number.slice(-10);
    if (!number.startsWith('+91') && /^\+[1-9]\d{7,14}$/.test(number)) return number;
    return null;
}

export const mobileHint = 'Enter a 10-digit Indian mobile number or include an international country code, such as +44.';
