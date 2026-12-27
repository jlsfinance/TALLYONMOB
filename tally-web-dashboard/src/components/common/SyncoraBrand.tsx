interface SyncoraBrandProps {
    theme?: 'light' | 'dark' | 'auto';
    subtitle?: string;
    iconSize?: number;
    wordmarkHeight?: number;
    iconOnly?: boolean;
    className?: string;
}

export default function SyncoraBrand({
    theme = 'auto',
    subtitle,
    iconSize = 36,
    wordmarkHeight = 17,
    iconOnly = false,
    className = '',
}: SyncoraBrandProps) {
    return (
        <span
            className={`syncora-brand inline-flex items-center select-none ${className}`.trim()}
            style={{
                display: 'inline-flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: Math.round(iconSize * 0.28),
                width: 'auto',
                height: 'auto',
                background: 'transparent',
                borderRadius: 0,
            }}
        >
            <img
                src="/app_icon.svg"
                alt={iconOnly ? 'SYNCORA' : ''}
                width={iconSize}
                height={iconSize}
                style={{ width: iconSize, height: iconSize, borderRadius: Math.round(iconSize * 0.24) }}
                className="shrink-0 object-contain"
            />
            {!iconOnly && (
                <span className="flex flex-col justify-center leading-none">
                    {theme === 'light' && (
                        <img
                            src="/syncora-wordmark.svg"
                            width={Math.round(wordmarkHeight * 818 / 196)} height={wordmarkHeight}
                            alt="SYNCORA"
                            style={{ height: wordmarkHeight, width: wordmarkHeight * 818 / 196 }}
                            className="object-contain object-left"
                        />
                    )}
                    {theme === 'dark' && (
                        <img
                            src="/syncora-wordmark-light.svg"
                            width={Math.round(wordmarkHeight * 818 / 196)} height={wordmarkHeight}
                            alt="SYNCORA"
                            style={{ height: wordmarkHeight, width: wordmarkHeight * 818 / 196 }}
                            className="object-contain object-left"
                        />
                    )}
                    {theme === 'auto' && (
                        <>
                            <img
                                src="/syncora-wordmark.svg"
                                width={Math.round(wordmarkHeight * 818 / 196)} height={wordmarkHeight}
                                alt="SYNCORA"
                                style={{ height: wordmarkHeight, width: wordmarkHeight * 818 / 196 }}
                                className="dark:hidden object-contain object-left"
                            />
                            <img
                                src="/syncora-wordmark-light.svg"
                                width={Math.round(wordmarkHeight * 818 / 196)} height={wordmarkHeight}
                                alt="SYNCORA"
                                style={{ height: wordmarkHeight, width: wordmarkHeight * 818 / 196 }}
                                className="hidden dark:block object-contain object-left"
                            />
                        </>
                    )}
                    {subtitle && (
                        <small className="mt-1 block text-[8.5px] font-bold uppercase tracking-[0.14em] opacity-70">
                            {subtitle}
                        </small>
                    )}
                </span>
            )}
        </span>
    );
}
