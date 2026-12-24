import type { ComponentProps } from 'react';
import { SalesLedger } from './SalesLedger';
import { InvoiceSeries } from './InvoiceSeries';

type Props = {
    ledger: ComponentProps<typeof SalesLedger>['model'];
    series: ComponentProps<typeof InvoiceSeries>['model'];
    disabled: boolean;
    loadingLedgers?: boolean;
    retry: () => void;
};

export function SalesInvoiceFields({ ledger, series, disabled, loadingLedgers, retry }: Props) {
    return (
        <section aria-label="Sales invoice details" className="min-w-0 space-y-3">
            <SalesLedger model={ledger} disabled={disabled || !!loadingLedgers} retry={retry} />
            <InvoiceSeries model={series} disabled={disabled} />
        </section>
    );
}
