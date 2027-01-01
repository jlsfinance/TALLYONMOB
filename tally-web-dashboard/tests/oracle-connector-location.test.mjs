import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectorLocation} from '../oracle-connector-location.mjs';
const version='3.2.72', digest='b'.repeat(64);
const name='SyncoraConnector-Setup-'+version+'.exe';
const url='https://github.com/jlsfinance/TALLYONMOB/releases/download/v'+version+'/'+name;
const file={name,state:'uploaded',size:100,digest:'sha256:'+digest,browser_download_url:url};
const checksum={...file,name:name+'.sha256',browser_download_url:url+'.sha256'};
const stable={tag_name:'v'+version,assets:[file,checksum]};
test('pin an exact stable version and support both clients',()=>{
 const config=connectorLocation(stable,version,digest);
 assert.ok(config.includes('location = /api/connector-download {'));
 assert.ok(config.includes('return 307 '+url+';'));
 assert.ok(config.includes(JSON.stringify({version,downloadUrl:url})));
 assert.ok(config.includes('return 405;'));
});
test('reject incomplete, private, stale, mismatched or redirected releases',()=>{
 for(const delta of [{prerelease:true},{draft:true},{tag_name:'v3.2.69'},{assets:[file]},
    {assets:[file,{...checksum,state:'new'}]},{assets:[{...file,digest:null},checksum]},
    {assets:[{...file,browser_download_url:'https://example.invalid/file'},checksum]}]){
   assert.throws(()=>connectorLocation({...stable,...delta},version,digest));
 }
 assert.throws(()=>connectorLocation(stable,version,'a'.repeat(64)));
 assert.throws(()=>connectorLocation(stable,'3.2.72; return 200',digest));
});
