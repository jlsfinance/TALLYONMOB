export function PaymentQr({src}) {
    return src ? <span className="bill-payment-qr"><img src={src} alt="UPI payment QR"/><span>Scan to pay</span></span> : null;
}
