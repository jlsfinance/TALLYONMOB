export const videoId = '5AW6SpQydYE'
export const watchUrl = 'https://www.youtube.com/watch?v=' + videoId
export const embedUrl = 'https://www.youtube-nocookie.com/embed/' + videoId
export const thumbnail = 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg'
export const chapters = [
    [0,'Full demo in Hindi'],
    [14,'Company & financial year'],
    [40,'Sales, balances & payments'],
    [139,'Quick operations'],
    [185,'Recent vouchers & parties'],
    [231,'Voucher search, filters & PDF'],
    [275,'Party ledger'],
    [353,'Sales & sync status'],
    [401,'Reports & stock'],
    [526,'Workflow recap']
]
export function videoSchema(){
    return {'@type':'VideoObject',name:'Tally का Data Mobile पर कैसे देखें? | Syncora Full Demo in Hindi',
        description:'See how to choose a Tally company, open a voucher PDF, review a party ledger and check sales, sync status and stock reports in Syncora.',
        thumbnailUrl:thumbnail,uploadDate:'2026-12-04',duration:'PT9M8S',inLanguage:'hi-IN',embedUrl,url:watchUrl}
}
