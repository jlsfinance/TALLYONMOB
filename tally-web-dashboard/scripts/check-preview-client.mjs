import {createHash} from 'node:crypto';
if (process.env.VERCEL_ENV !== 'preview') throw new Error('Preview only');
const id = process.env.AUTHACTION_CLIENT_ID?.trim();
if (!id || createHash('sha256').update(id).digest('hex') !== '3575f4889d8c313f6e3266c05b98369a0687d59824fff11c822a3722be474d14') {
    throw new Error('Preview AuthAction client ID is absent or different');
}
console.log('Preview AuthAction client ID matches');
