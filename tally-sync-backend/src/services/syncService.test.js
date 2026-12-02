jest.mock('../config/supabaseIdentity', () => ({
    supabaseIdentity: { from: jest.fn() },
}));

const SyncService = require('./syncService');

describe('SyncService.getMaxAlterId', () => {
    test('compares digit strings numerically so 1200 beats 999', () => {
        const result = SyncService.getMaxAlterId([
            { alterId: '999' },
            { alter_id: '1200' },
            { alterId: '45' },
        ]);
        expect(result).toBe('1200');
    });

    test('handles numeric values and large integer alter IDs', () => {
        expect(SyncService.getMaxAlterId([{ alterId: 999 }, { alterId: 1200 }])).toBe('1200');
        expect(
            SyncService.getMaxAlterId([
                { alter_id: '9007199254740993' },
                { alter_id: '9007199254740999' },
            ])
        ).toBe('9007199254740999');
    });

    test('returns null for empty arrays or items without alter_id', () => {
        expect(SyncService.getMaxAlterId([])).toBeNull();
        expect(SyncService.getMaxAlterId(null)).toBeNull();
        expect(SyncService.getMaxAlterId([{ id: 'v1' }, { alterId: '   ' }])).toBeNull();
    });
});
