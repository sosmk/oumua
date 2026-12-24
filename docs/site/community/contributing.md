# Contributing

Thank you for helping. Every contribution is reviewed by a person.

## Report a bug

Include:

1. `oumua version` and your operating system;
2. the smallest program that shows the problem (a Playground share link is ideal);
3. what you expected and what happened, including the full error message.

## Report a security problem

Don't open a public issue. Email the contact address on the [community page](/community/) with "SECURITY" in the subject. We'll acknowledge it and keep you informed. See the security policy in the repository (`docs/SECURITY.md`).

## Improve the documentation

Docs are Markdown files in `docs/site/`. Every ```` ```oumua ```` block is compiled by the test suite, and complete programs are run; when a page shows "Output:", the program must print exactly that. Run `npm test` before you send a change.

## Change the code

```sh
npm install
npm run build
npm test            # the whole suite; browser tests skip if Playwright isn't installed
```

- Keep changes focused and add tests for new behaviour.
- Don't add runtime dependencies; OUMUA's toolchain has none.
- Don't weaken or skip tests to make a change pass.

## Publish packages

Libraries, agents and templates help everyone. See [Marketplace](#/platform/marketplace).

## Code of conduct

Be kind, assume good intent, and keep discussions about ideas, not people. Harassment, discrimination and spam aren't tolerated in any OUMUA space, including package listings and reviews.
