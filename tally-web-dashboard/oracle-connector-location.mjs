import {pathToFileURL} from 'node:url';
import {selectWindowsRelease} from './api/_lib/connector-download.js';

// Generate offline first. Include only in the production server after the release gate.
export function connectorLocation(release, version, digest) {
    if (!/^[0-9a-f]{64}$/i.test(digest) || !/^\d{1,8}(?:\.\d{1,8}){2,3}$/.test(version))
        throw Error('A version and SHA-256 are required');
    const candidate = selectWindowsRelease([release]);
    if (!candidate || candidate.version !== version) throw Error('Stable installer unavailable');
    const url = candidate.downloadUrl;
    const asset = release.assets.find(a=>a.browser_download_url===url);
    if (asset.digest?.toLowerCase() !== 'sha256:'+digest.toLowerCase()) throw Error('Installer digest mismatch');
    if (!release.assets.some(a=>a.name===asset.name+'.sha256' && a.browser_download_url===url+'.sha256' &&
        a.state==='uploaded' && a.size>=64)) throw Error('Checksum unavailable');
    const json = JSON.stringify({version,downloadUrl:url});
    return [
        'location = /api/connector-download {',
        '    if ($request_method !~ ^(GET|HEAD)$) { return 405; }',
        '    add_header Cache-Control "no-store" always;',
        '    default_type application/json;',
        "    if ($arg_format = json) { return 200 '"+json+"'; }",
        '    return 307 '+url+';',
        '}',
    ].join('\n');
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
    const [, , version, digest] = process.argv;
    if (!/^\d{1,8}(?:\.\d{1,8}){2,3}$/.test(version)) throw Error('Invalid version');
    const r = await fetch('https://api.github.com/repos/jlsfinance/TALLYONMOB/releases/tags/v'+version,
        {redirect:'error',signal:AbortSignal.timeout(10000)});
    if (!r.ok) throw Error('Release unavailable');
    console.log(connectorLocation(await r.json(),version,digest));
}
