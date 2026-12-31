import test from 'node:test';
import assert from 'node:assert/strict';
import {itemMrp,applyLastMrp,lineMrp,lastSaleMrp} from '../src/lib/itemMrp.mjs';

const stock={raw_data:{mrp_rate:389,allow_mrp_modification:true}};
const last={date:'2026-12-20',rate:429};

test('last sale overrides only the voucher, never the selling rate or stock master',()=>{
    const line={rate:200,...itemMrp(stock)};
    const selected=applyLastMrp(line,last);
    assert.equal(selected.mrp_rate,429);
    assert.equal(selected.mrp_modified,true);
    assert.equal(selected.rate,200);
    assert.equal(stock.raw_data.mrp_rate,389);
    assert.equal(applyLastMrp(line,null).mrp_rate,389);
    assert.equal(applyLastMrp({...selected,mrp_rate:455},last).mrp_rate,455);
    assert.equal(lineMrp({raw_data:{mrp_rate:'455.00'}},stock).mrp_rate,455);
    assert.equal(applyLastMrp(line,{...last,rate:389}).mrp_modified,false);
});

test('locked master retains the permitted amount and exposes last MRP for reference',()=>{
    const locked=applyLastMrp(itemMrp({mrp_rate:300}),last);
    assert.equal(locked.mrp_rate,300);
    assert.equal(locked.previous_mrp,429);
    assert.equal(locked.mrp_modified,false);
    assert.equal(itemMrp({rate:200}).mrp_rate,undefined);
});

test('last MRP scopes both tables and uses numeric Tally IDs across same-day pages',async()=>{
    const calls=[];
    const query={};
    for(const key of ['eq','in','not','lte','order','select','range']) query[key]=(...args)=>{
        calls.push([key,...args]);return query;
    };
    const sale=(id,date=last.date)=>({master_id:String(id),voucher_date:date,voucher_stock_entries:[{mrp:String(id+300)}]});
    const repeated={...sale(100),voucher_stock_entries:[
        {line_index:'2',mrp:'219.00'},{line_index:'1',mrp:'209.00'}]};
    const pages=[Array.from({length:25},(_,i)=>sale(99-i)),[repeated,sale(101,'2026-12-19')]];
    query.abortSignal=async()=>({data:pages.shift()});
    const db={from:()=>query};
    const result=await lastSaleMrp(db,'co','Widget',last.date,['Sales','Wholesale']);
    assert.equal(result.rate,219);
    for(const filter of [['eq','company_id','co'],['eq','voucher_stock_entries.company_id','co'],
        ['eq','voucher_stock_entries.stock_item_name','Widget'],['lte','voucher_date',last.date],
        ['in','voucher_type',['Sales','Wholesale']],['eq','is_deleted',false],
        ['eq','voucher_stock_entries.is_deleted',false],['not','is_cancelled','is',true],
        ['not','is_optional','is',true]]) assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(filter)));
});

import {salePrice,calculateVoucherEdit} from '../src/lib/voucherEditTotals.mjs';

test('MRP discount sets the unit rate once, otherwise discount applies to entered rate',()=>{
    const line={quantity:2,rate:300,gst_rate:5,discount_type:'PERCENTAGE',discount_value:33};
    const price=mrp_rate=>calculateVoucherEdit([salePrice({...line,mrp_rate})]).lines[0];
    for (const mrp of [undefined,0,null]) {
        const row=price(mrp);
        assert.deepEqual([row.rate,row.discount_amount,row.taxable_amount],[300,198,402]);
    }
    const row=price(480);
    assert.deepEqual([row.rate,row.discount_amount,row.taxable_amount,row.gst_amount],[321.60,0,643.20,32.16]);
    assert.equal(salePrice({...line,rate:0,mrp_rate:480}).rate,321.6);
    assert.equal(salePrice({...line,mrp_rate:480,discount_type:'AMOUNT'}).rate,447);
    assert.equal(salePrice({...line,mrp_rate:480,discount_value:0}).rate,300);
    assert.throws(()=>calculateVoucherEdit([salePrice({...line,mrp_rate:480,discount_value:101})]),/MRP/);
});

import {editPrice,editPriceInput} from '../src/lib/voucherEditTotals.mjs';
import {hydratePendingVoucher} from '../src/lib/voucherEditHydration.mjs';

test('edited MRP price survives save and reopen without a second deduction',()=>{
    const input={stock_item_name:'Goods',quantity:2,rate:300,mrp_rate:480,gst_rate:5,
        discount_type:'PERCENTAGE',discount_value:33,priceEdited:true};
    const save=row=>calculateVoucherEdit([editPrice(row)]).lines[0];
    for(const key of ['items','inventory_entries']) {
        const saved=save(input);
        const line=editPriceInput(hydratePendingVoucher({voucher_data:{[key]:[saved]}}).items[0]);
        assert.equal(line.discount_value,33);
        assert.equal(save(line).taxable_amount,643.2);
        assert.equal(save({...line,mrp_rate:500}).rate,335);
        assert.equal(save({...line,discount_value:0}).rate,480);
        assert.equal(save({...line,discount_type:'AMOUNT'}).rate,447);
        assert.equal(save({...line,discount_value:10}).discount_amount,0);
    }
    assert.equal(save({...input,mrp_rate:undefined}).taxable_amount,402);
    assert.equal(save({...input,priceEdited:false}).taxable_amount,402);
});

test('edited Qty flows to matching Tally quantities while independent overrides survive', () => {
  const original = {quantity:1, actual_quantity:'1.00', billed_quantity:1};
  const row = editPriceInput(original);
  row.quantity = 2;
  assert.equal(row.actual_quantity ?? row.quantity, 2);
  assert.equal(row.billed_quantity ?? row.quantity, 2);
  assert.equal(original.billed_quantity, 1);
  const split = editPriceInput({quantity:2, actual_quantity:3, billed_quantity:0});
  assert.equal(split.actual_quantity, 3);
  assert.equal(split.billed_quantity, 0);
});
