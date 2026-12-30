import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectWindowsRelease } from '../api/_lib/connector-download.js';

function release(version, options = {}) {
    const asset = 'SyncoraConnector-Setup-' + version + '.exe';
    return {
        tag_name: 'v' + version,
        published_at: '2026-12-02T00:00:00Z',
        assets: [{
            name: asset,
            size: 100,
            state: 'uploaded',
            browser_download_url: 'https://github.com/jlsfinance/TALLYONMOB/releases/download/v' + version + '/' + asset,
        }],
        ...options,
    };
}

test('downloads only the newest stable Windows release with its uploaded installer', () => {
    const latest = selectWindowsRelease([
        release('3.2.9'),
        release('3.2.10'),
        release('4.0.0', { prerelease: true }),
        release('5.0.0', { draft: true }),
        release('6.0.0', { tag_name: 'android-v6.0.0' }),
        release('7.0.0', { assets: [{ name: 'TallyLink.apk', state: 'uploaded', size: 200 }] }),
        release('8.0.0', { assets: [{ ...release('8.0.0').assets[0], state: 'new' }] }),
    ]);
    assert.equal(latest.version, '3.2.10');
    assert.match(latest.downloadUrl, /\/v3\.2\.10\/SyncoraConnector-Setup-3\.2\.10\.exe$/);
});

test('ignores mismatched asset destinations', () => {
    const untrusted = release('9.0.0');
    untrusted.assets[0].browser_download_url = 'https://example.com/installer.exe';
    assert.equal(selectWindowsRelease([untrusted]), null);
});

test('Windows download and PC updater agree when GitHub is unavailable', async t => {
    const {default: handler} = await import('../api/_lib/connector-download.js');
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
    const headers = {};
    const res = {
        setHeader(key,value) { headers[key]=value; },
        status(code) { this.code=code; return this; },
        json(data) { this.body=data; },
        end() {},
    };
    await handler({method:'GET',query:{format:'json'}},res);
    assert.equal(res.code,200);
    assert.equal(res.body.version,'3.2.65');
    await handler({method:'HEAD',query:{}},res);
    assert.equal(res.code,307);
    assert.equal(headers.Location,res.body.downloadUrl);
    assert.equal(headers.Location,release('3.2.65').assets[0].browser_download_url);
});
