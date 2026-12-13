import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import './PageSearch.css';

interface FieldProps {
    label?: string;
    placeholder: string;
    value: string;
    onValue: (text: string) => void;
}

function useDismiss(open: boolean, close: () => void) {
    useLayoutEffect(() => {
        if (!open) return;
        const dismiss = (event: Event) => { event.preventDefault(); close(); };
        const escape = (e: globalThis.KeyboardEvent) => {
            if (!e.isComposing && e.key === 'Escape') dismiss(e);
        };
        document.addEventListener('syncora:close-search', dismiss);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('syncora:close-search', dismiss);
            document.removeEventListener('keydown', escape);
        };
    }, [open, close]);
}

export function SearchField({label, placeholder, value, onValue, onClose, inputRef, onKeyDown}: FieldProps & {
    onClose: () => void;
    inputRef?: Ref<HTMLInputElement>;
    onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
    return <div className="sync-search-field" role="search">
        <Search size={18} aria-hidden />
        <input type="text" inputMode="search" enterKeyHint="search" autoComplete="off"
            autoFocus ref={inputRef} aria-label={label || placeholder} placeholder={placeholder}
            value={value} onChange={e => onValue(e.target.value)}
            onKeyDown={e => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
                else if (onKeyDown) onKeyDown(e);
                else if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
            }} />
        <button type="button" aria-label="Close search" onClick={onClose}><X size={19} /></button>
    </div>;
}

export function PageSearch({iconOnly, onOpenChange, ...field}: FieldProps & {
    iconOnly?: boolean;
    onOpenChange?: (open: boolean) => void;
}) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const label = field.label || field.placeholder;
    function close() {
        field.onValue('');
        setOpen(false);
        onOpenChange?.(false);
        trigger.current?.focus({preventScroll:true});
    }
    useDismiss(open, close);
    useLayoutEffect(() => {
        if (!open) return;
        const host = trigger.current?.closest('main');
        if (host && iconOnly) {
            host.scrollTop = 0;
            host.querySelector('.app-content')?.scrollIntoView({block:'start',behavior:'instant'});
        }
    }, [open, iconOnly]);
    return <>
        <button ref={trigger} type="button" className={iconOnly ? 'sync-search-trigger is-icon' : 'sync-search-trigger'}
            aria-label={label} title={label} aria-expanded={open} data-filtered={!!field.value}
            onClick={() => {
                document.dispatchEvent(new Event('syncora:close-search'));
                setOpen(true);
                onOpenChange?.(true);
            }}>
            <Search size={18} aria-hidden />
            {!iconOnly && <span>{field.value || field.placeholder}</span>}
        </button>
        {open && createPortal(<div className="sync-search-dock">
            <SearchField {...field} onClose={close} />
        </div>, document.body)}
    </>;
}

/** Pickers retain their form value when the search is dismissed. */
export function SearchPicker({selected, open, onOpen, onClose, children, autoFocus, inputRef, onKeyDown, ...field}: FieldProps & {
    selected?: string;
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
    autoFocus?: boolean;
    inputRef?: Ref<HTMLInputElement>;
    onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
    children?: ReactNode;
}) {
    const button = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => { if (autoFocus) onOpen(); }, []);
    useDismiss(open, onClose);
    function close() {
        onClose();
        button.current?.focus({preventScroll:true});
    }
    return <>
        <button ref={button} className="sync-search-trigger" type="button" aria-expanded={open}
            aria-label={field.label || field.placeholder} onClick={() => {
                document.dispatchEvent(new Event('syncora:close-search'));
                onOpen();
            }}>
            <Search size={18} aria-hidden /><span>{selected || field.value || field.placeholder}</span>
        </button>
        {open && createPortal(<div className="sync-search-shade" onClick={e => {
            e.stopPropagation();
            if (e.target === e.currentTarget) close();
        }}>
            <div className="sync-search-dock">
                <SearchField {...field} onClose={close} inputRef={inputRef}
                    onKeyDown={e => {
                        onKeyDown?.(e);
                        if (e.key === 'Enter' && !e.defaultPrevented) { e.preventDefault(); close(); }
                    }} />
                <div className="sync-search-options">{children}</div>
            </div>
        </div>, document.body)}
    </>;
}
