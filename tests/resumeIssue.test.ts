import test from "node:test";
import assert from "node:assert/strict";
import {resumeIssue} from "../lib/resumeIssue";
import {sealEdition,editionFooter,checkEdition} from "../lib/editionSeal";
test("Resume keeps the live prefix and authenticates the combined News Room edition",()=>{
 const issue={posts:sealEdition(["# Week 6 preview\n**Jump to**","## CPU Recaps\nnew","## Recruiting Report",editionFooter("https://example.org")]),art:{}};
 const prefix=[issue.posts[0],"## CPU Recaps\noriginal"];
 const {posts}=resumeIssue(issue,prefix);
 assert.deepEqual(posts.slice(0,2),prefix);
 assert.ok(checkEdition(posts));
 assert.throws(()=>resumeIssue(issue,[prefix[0],issue.posts[2]]));
 assert.throws(()=>resumeIssue(issue,[]));
});
