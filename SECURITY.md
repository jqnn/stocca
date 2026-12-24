# Security policy

stocca stores user accounts, API keys and the credentials of connected directory and mail servers. Security reports are therefore handled with priority.

## Supported versions

Security fixes are released for the current state of `main` only. Update to the latest image before reporting an issue, if possible.

| Version | Supported |
|---|---|
| `latest` image (branch `main`) | Yes |
| Older images (commit SHA tags) | No |

## Reporting a vulnerability

**Do not report vulnerabilities in public issues, discussions or pull requests.**

Use [GitHub's private vulnerability reporting](https://github.com/jqnn/stocca/security/advisories/new) instead. Please include:

- the image tag or commit of stocca
- how stocca is deployed (Docker or from source, reverse proxy, local accounts or AD/LDAP)
- the steps to reproduce the issue, or a proof of concept
- the impact you expect, and which role an attacker needs

Remove passwords, API keys and other credentials from logs and configuration files before sending them.

## What to expect

| Step | Target |
|---|---|
| First response | Within 7 days |
| Fix for critical vulnerabilities | Within 30 days of confirmation, where possible |

You will be kept informed about the progress. Once a fix is available, a security advisory is published, and you are credited in it unless you prefer to remain anonymous. Please keep the details confidential until then.

## Scope

In scope is the code in this repository and the Docker images published from it. Examples:

- bypassing sign-in or the login rate limit
- accounts or API keys doing more than their global or warehouse role allows
- disclosure of password hashes, API keys, or LDAP and SMTP credentials
- reaching `/setup` after the first user exists
- escaping the restrictions of the [demo mode](README.md#demo-mode)

Not in scope:

- attacks that require an administrator account, access to the host or access to the database
- risks described in the [README](README.md), such as `/setup` being open until the first user exists, or a reverse proxy that does not overwrite `X-Forwarded-For`
- installations that are exposed to the internet without HTTPS
