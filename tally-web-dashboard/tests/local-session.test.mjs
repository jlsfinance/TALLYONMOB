import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';

test('dashboard cleanup limits Supabase logout to the current session',async()=>{
    const source=readFileSync(new URL('../src/lib/insforge.js',import.meta.url),'utf8');
    const options=source.match(/const clearLocalSession = async .*?auth\.signOut\(\{ scope: '(\w+)' \}\)/s);
    assert.equal(options?.[1],'local');
    const calls=[];
    const session={access_token:'test-only',refresh_token:'test-only',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'sample'}};
    const storage=new Map([['sample',JSON.stringify(session)]]);
    const client=createClient('https://test.invalid','dummy',{
        auth:{autoRefreshToken:false,detectSessionInUrl:false,storageKey:'sample',storage:{
            getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)
        }},
        global:{fetch:async url=>{calls.push(new URL(url));return new Response(null,{status:204});}}
    });
    const {error}=await client.auth.signOut({scope:options[1]});
    assert.ifError(error);
    assert.equal(calls.length,1);
    assert.equal(calls[0].pathname,'/auth/v1/logout');
    assert.equal(calls[0].searchParams.get('scope'),'local');
    assert.equal(storage.has('sample'),false);
});
