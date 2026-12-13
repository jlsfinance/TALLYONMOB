export const numberToWords = (num) => {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
        'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const minorUnits = Math.round(Math.abs(Number(num) || 0) * 100);
    const rupees = Math.floor(minorUnits / 100);
    const paise = minorUnits % 100;
    const paiseWords = paise ? ` and ${convertLessThanHundred(paise)} Paise` : '';
    return `${wholeRupees(rupees)} Rupees${paiseWords} Only`;

    function wholeRupees(n) {
        if (n === 0) return 'Zero';
        const crore = Math.floor(n / 10000000);
        const lakh = Math.floor((n % 10000000) / 100000);
        const thousand = Math.floor((n % 100000) / 1000);
        const hundred = Math.floor((n % 1000) / 100);
        const remainder = n % 100;
        return [
            crore > 0 && `${wholeRupees(crore)} Crore`,
            lakh > 0 && `${convertLessThanHundred(lakh)} Lakh`,
            thousand > 0 && `${convertLessThanHundred(thousand)} Thousand`,
            hundred > 0 && `${ones[hundred]} Hundred`,
            remainder > 0 && convertLessThanHundred(remainder),
        ].filter(Boolean).join(' ');
    }

    function convertLessThanHundred(n) {
        if (n < 20) return ones[n];
        return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    }
};
