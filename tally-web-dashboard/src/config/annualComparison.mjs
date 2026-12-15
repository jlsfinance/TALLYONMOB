export function annualComparison(accounts) {
    if (!Number.isInteger(accounts) || accounts < 1 || accounts > 20) throw new RangeError('Choose 1 to 20 accounts')
    const packs = 12 * 159 * accounts
    const annual = 999 * accounts
    return {packs, annual, savings:packs-annual}
}
