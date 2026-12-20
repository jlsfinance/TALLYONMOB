import test from 'node:test';
import assert from 'node:assert/strict';
import {contactMobile} from '../src/lib/contactMobile.mjs';

test('empty field is optional',()=>assert.equal(contactMobile('  '),''));
test('normalize Indian national and international dialing formats',()=>{
    for (const input of ['9876543210','09876543210','91 98765 43210','+91-98765-43210'])
        assert.equal(contactMobile(input),'+919876543210');
});
test('preserve explicit non-Indian country codes',()=>{
    assert.equal(contactMobile('+44 7700 900123'),'+447700900123');
});
test('do not store malformed values',()=>{
    for (const input of ['---','911','1234567890','+91 1234567890','call9876543210','+9999999999999999','9876543210+'])
        assert.equal(contactMobile(input),null);
});
