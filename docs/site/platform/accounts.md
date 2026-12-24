# Accounts, organizations and API keys

## Your account

- **Create an account** with an email address, a username and a password of at least 10 characters. Confirm the email address from the link we send; publishing packages, using the assistant and deploying apps need a verified address.
- **Password reset** sends a single-use link that expires.
- **Sessions:** Account → Sessions lists where you're signed in; sign out any of them.
- **Notifications:** security mail is always sent; package activity, Cloud alerts and product news can be turned on or off.
- **Export your data:** Account → Export downloads your profile, sessions, API key names, organization memberships, personal projects with their files, and your activity history as JSON.
- **Delete your account:** Account → Delete (confirm with your password) removes your account, sessions, API keys, memberships and personal projects. The audit trail keeps the actions but drops your identity and IP addresses. If you are the only owner of an organization, transfer ownership or delete the organization first. Published package versions remain available to projects that depend on them.

## API keys

API keys let the CLI and Studio Desktop act as you. Create them in **Account → API keys**. A key is shown once; store it in the tool that needs it (`oumua login`, or Studio Desktop's **Connect**). Revoke a key you no longer use or think was exposed. You get an email whenever a key is created.

## Organizations

Organizations own projects, packages and Cloud apps together.

| Role | Can |
|---|---|
| owner | everything, including deleting the organization and managing owners |
| admin | manage members and invitations, settings, all projects and apps |
| member | create and edit projects, publish packages, deploy apps |
| viewer | read projects and apps |

Invite people by email from the organization page; invitations expire. Every membership change is recorded in the organization's activity log.

## Platform staff

Server operators can grant platform roles (owner, admin, moderator, support) for the admin dashboard. Every staff action is written to the audit log.
