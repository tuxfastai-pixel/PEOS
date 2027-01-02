import assert from "node:assert/strict";
import test from "node:test";
import {readAdminBatch} from "../../domains/school-admin/http";
import {AdminError} from "../../domains/school-admin/service";
import {bulkInvitationSchema} from "../../domains/school-admin/bulkInvitations";
import {learnerBatchSchema} from "../../domains/school-admin/learners";

function batchRequest(raw:string, extra:Record<string,string>={}, signed=true){
  let offset=0;
  const bytes=Buffer.from(raw);
  const stream=new ReadableStream<Uint8Array>({pull(controller){
    if(offset>=bytes.length){controller.close();return;}
    const end=Math.min(bytes.length,offset+4096);
    controller.enqueue(new Uint8Array(bytes.subarray(offset,end)));
    offset=end;
  }});
  return new Request('https://spacecase.example.test/api',{
    method:'POST',
    headers:{origin:'https://spacecase.example.test',...(signed?{authorization:'Bearer test-session'}:{}),...extra},
    body:stream,duplex:'half',
  } as RequestInit & {duplex:'half'});
}
function validBatch(key:'recipients'|'learners'){
  return key==='recipients'?{recipients:Array.from({length:50},(_,i)=>({email:`teach${i}@example.test`,roleCode:'TEACHER'}))}:
    {learners:Array.from({length:50},(_,i)=>({admissionNumber:`SYN-${i}`,givenName:'漢'.repeat(80),familyName:'漢'.repeat(80)}))};
}

test("administrative batch bodies reject oversized or over-counted collections before schema validation",async()=>{
  const keys=['recipients','learners'] as const;
  for(const key of keys){
    const reject=(req:Request,status:number)=>assert.rejects(readAdminBatch(req,key),
      (error:unknown)=>error instanceof AdminError&&error.code==='INVALID_INPUT'&&error.status===status);
    await reject(batchRequest('{"'+key+'":'),400);
    await reject(batchRequest(JSON.stringify({[key]:Array(51).fill({})})),400);
    const large=JSON.stringify({[key]:['x'.repeat(80_000)]});
    await reject(batchRequest(large),413);
    await reject(batchRequest(large,{'content-length':'1'}),413);
    const expected=validBatch(key);
    const input=await readAdminBatch(batchRequest(JSON.stringify(expected)),key);
    assert.deepEqual(input,expected);
    if(key==='recipients')assert.equal(bulkInvitationSchema.parse(input).recipients.length,50);
    else assert.equal(learnerBatchSchema.parse(input).learners.length,50);
  }
});
