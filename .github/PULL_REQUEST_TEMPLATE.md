## Summary
<!-- Briefly describe what this PR changes and why. -->

## Type of change
- [ ] Bug fix
- [ ] New feature (vertical slice: backend + UI + tests)
- [ ] Security / encryption / gateway change
- [ ] Documentation / chore

## Security & privacy checklist
- [ ] No secrets, `.env.local`, tokens, daily codes, or message plaintext committed or logged.
- [ ] E2EE guarantees and Matrix gateway authorization allowlist are preserved (or changes are explicitly explained).
- [ ] Server-side authorization and CSRF same-origin checks enforced on new/modified endpoints.

## Verification checklist
- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm run gateway:typecheck`
- [ ] `npx vitest run --maxWorkers=4`
- [ ] `npm run build`
- [ ] `npm run test:integration` *(required if touching gateway, Synapse, or E2EE code)*
- [ ] Updated relevant docs / `docs/IMPLEMENTATION_STATUS.md` if behavior changed.
