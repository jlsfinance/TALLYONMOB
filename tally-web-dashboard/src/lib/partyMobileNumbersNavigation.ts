export const PARTY_MOBILE_NUMBERS_PATH = '/party-mobile-numbers';
export const PARTY_MOBILE_NUMBERS_NEXT = '?next=party-mobile-numbers';
export const PARTY_MOBILE_NUMBERS_OAUTH_KEY = 'syncora.party-mobile-numbers.oauth';

export function getPartyMobileNumbersDestination(search: string) {
    return new URLSearchParams(search).get('next') === 'party-mobile-numbers'
        ? PARTY_MOBILE_NUMBERS_PATH
        : null;
}
