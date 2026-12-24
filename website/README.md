# Oumua website

The public site: homepage, in-browser Playground, lessons and docs. It is plain files. There is no build step. Accounts, saved projects and published apps live in Supabase; its tables and rules are in `../supabase/setup.sql`.

- Put your GitHub and tester form links in `site-config.js`. Empty links stay hidden.
- To publish with Vercel, open a terminal in this folder and run `npx vercel`, then `npx vercel --prod`.
- To preview it on your computer, run `npx serve .` and open the address it prints.
- Never add secret keys or `.env` files here (the two Supabase values in `site-config.js` are public ones). Everything in this folder is public.

`lib/` is the compiled Oumua compiler and VM. AI examples in the Playground use scripted answers.
