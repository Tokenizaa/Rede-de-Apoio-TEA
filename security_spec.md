# Security Specification — Rede de Apoio TEA

## 1. Data Invariants
1. **Default Deny**: No Firestore document is readable or writable unless explicitly authorized after authentication and email verification (`email_verified == true`).
2. **PII & Child Data Isolation**:
   - `profiles_private/{uid}` is readable/writable ONLY by `uid` or verified Admin.
   - `children_private_profiles/{childId}` is readable/writable ONLY by `parentUid == request.auth.uid` (no public reads, no cross-user reads, no blanket queries).
3. **Private Conversation Isolation (Scenario D)**:
   - `conversations/{conversationId}` is readable/listable ONLY when `request.auth.uid in resource.data.participantUids`.
   - `conversations/{conversationId}/messages/{messageId}` is readable/writable ONLY when `exists(/databases/$(database)/documents/conversations/$(conversationId)/members/$(request.auth.uid))`.
4. **Privilege Escalation Prevention**:
   - Users cannot self-assign `superadmin`, `admin`, `moderator`, or `professional` in `/roles/{uid}`.
   - Users cannot set `verificationStatus == 'verified'` on `/professionals/{profId}` unless they are verified Admins.
   - Users cannot modify `moderationStatus` on `/posts/{postId}` to bypass moderation unless they are Moderators/Admins.
5. **Temporal & Structural Integrity**:
   - Every `create` validates exact key allowlists (`hasAll` + `hasOnly`), string `.size()` caps, and `createdAt == request.time`.
   - Every `update` invokes `isValid[Entity](incoming())`, checks immutable fields (`authorUid`, `parentUid`, `createdAt`), and uses `affectedKeys().hasOnly(...)` action branches.

## 2. Dirty Dozen Adversarial Payloads
1. **Self-Admin Escalation**: Creating `/roles/{myUid}` with `{ uid: myUid, role: "admin", ... }` as a regular caregiver -> `PERMISSION_DENIED`.
2. **Ghost Field Injection on Profile**: Creating `/profiles_public/{myUid}` with an extra shadow field `isVerified: true` -> `PERMISSION_DENIED`.
3. **Unverified Email Spoofing**: Sending request with `email: "olfnetto@gmail.com"` and `email_verified: false` -> `PERMISSION_DENIED`.
4. **Cross-User Private Profile Read**: Reading `/profiles_private/{otherUid}` as a non-admin caregiver -> `PERMISSION_DENIED`.
5. **Child Data Leak / Blanket List**: Listing `/children_private_profiles` without `parentUid == request.auth.uid` -> `PERMISSION_DENIED`.
6. **Unauthorized Private Chat Read (Scenario D)**: Reading `/conversations/{convB}/messages/{msg1}` when caller is not in `/conversations/{convB}/members/{uid}` -> `PERMISSION_DENIED`.
7. **Fake Sender Chat Message**: Creating a message in a conversation with `senderUid: "otherUser"` -> `PERMISSION_DENIED`.
8. **Self-Verified Professional**: Creating `/professionals/{id}` with `verificationStatus: "verified"` as a non-admin user -> `PERMISSION_DENIED`.
9. **Resource Poisoning (Oversized ID / String)**: Writing document with 2KB ID or 50KB post body -> `PERMISSION_DENIED`.
10. **Immutable Author Hijack**: Updating `/posts/{postId}` changing `authorUid` -> `PERMISSION_DENIED`.
11. **Terminal Report Tampering**: Updating a resolved `/reports/{reportId}` back to `open` as a non-moderator -> `PERMISSION_DENIED`.
12. **Client-Forged Server Timestamp**: Creating `/posts/{postId}` with backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
