import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasVerifiedGmail } from '../lib/http.mjs';

const email='reader@gmail.com';
const user={id:'reader',email,email_confirmed_at:'2026-12-04',identities:[
  {provider:'google',identity_data:{email,email_verified:true}}
]};
const bearer=(method,sub='reader')=>'Bearer header.'+
  Buffer.from(JSON.stringify({sub,amr:[{method}]})).toString('base64url')+'.test';

test('identity policy requires a matching verified Gmail on a supported session',()=>{
  assert.equal(hasVerifiedGmail(user,bearer('oauth')),true);
  assert.equal(hasVerifiedGmail(user,bearer('password')),false);
  const passwordUser={...user,identities:[{provider:'email',identity_data:{email}}]};
  assert.equal(hasVerifiedGmail(passwordUser,bearer('password')),true);
  assert.equal(hasVerifiedGmail({...passwordUser,email_confirmed_at:null},bearer('password')),false);
  assert.equal(hasVerifiedGmail(passwordUser,bearer('oauth')),false);
  assert.equal(hasVerifiedGmail(user,bearer('oauth','other')),false);
  assert.equal(hasVerifiedGmail({...user,email:'reader@gmail.com.example.org'},bearer('oauth')),false);
  assert.equal(hasVerifiedGmail({...user,email:'reader@example.org'},bearer('oauth')),false);
  assert.equal(hasVerifiedGmail({...user,email_confirmed_at:null},bearer('oauth')),false);
  assert.equal(hasVerifiedGmail({...user,identities:[{provider:'google',identity_data:{email,email_verified:false}}]},bearer('oauth')),false);
  assert.equal(hasVerifiedGmail({...user,identities:[]},bearer('oauth')),false);
});
