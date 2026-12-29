# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.2] - 2026-12-29

Changes requested by the n8n verification review. Workflows and credentials do not change.

### Fixed

- The codex files identify each node by its full type (`n8n-nodes-nfe.nfe` and `n8n-nodes-nfe.nfeTrigger`).
- When the **NFE.io Trigger** cannot load the event types and uses the list shipped with the package, it now writes the reason to the n8n log.

### Changed

- The compiled files keep the comments of the source code.

## [0.3.1] - 2026-12-28

### Fixed

- **Failed items now go to the error output.** With **On Error: Continue (using error output)**, items that failed (an invoice refused by the city, an invalid CPF or CNPJ, a missing permission) left through the success output, and the error output stayed empty. A workflow could handle a refused invoice as an issued one. In the error output, the item has the input fields plus `error` (what happened) and `message` (the reason and how to fix it).

**Check your workflows** if a NFE.io node uses this setting. An If that looks for `error` in the success output no longer finds the failed items: connect the error output. The other settings of **On Error** do not change, and with **Continue** the item is still `{ error, description }`.

### Added

- An agent skill, `nfeio-n8n`, that teaches AI assistants to build workflows with this package: `npx skills add nfe/n8n-nodes-nfe`. It is read from GitHub and is not in the npm package.
- Example workflows: a monthly billing run and an alert for refused invoices.

## [0.3.0] - 2026-12-24

Support for the NFE.io API key v2 (`brs_`). Credentials with v1 keys do not change.

### Added

- The credential test gives a message for each refusal: 401 (key not accepted), 403 (a valid v2 key without **Consultar emitente** (`taxpayer:read`), which says to save the credential and use the **By ID** mode) and 404 (a key for all subscriptions, `brg_`). n8n still shows the 403 as a failed test, because a declarative test cannot accept a status outside 2xx.
- Clear messages when the key lacks a permission, in the company list (it points to the **By ID** mode), in the **Company** resource and in the other operations, and when a `brg_` key is used.
- The README explains how to create a v2 key and which permissions each operation needs.

### Changed

- The lookups use the **API Key** when the **Data API Key** is empty, for a v2 key (`brs_`) with the lookup permissions. A v1 key with an empty Data API Key still stops before any request, as before, now with a message that mentions the v2 option.
- Spaces and line breaks around a pasted key are removed before the request.
- The descriptions of **API Key** and **Data API Key** present the v2 key first and the v1 keys as legacy.

## [0.2.1] - 2026-11-06

Maintenance release. The published package and the behavior of the nodes do not change.

### Changed

- Updated the development dependencies and the pinned copy of the n8n community package scanner to resolve security alerts. These tools are used only to build, test and check the package; the published package still has no runtime dependencies.
- The check that runs after publishing waits longer for the npm registry to serve the new version (10 attempts, 30 seconds apart).

## [0.2.0] - 2026-11-06

A rewrite of the NFE.io node with the NFS-e API V3 and the tax reform fields, plus a trigger node and lookups. See [Migrating from 0.1](README.md#migrating-from-01).

### BREAKING CHANGES

- The **NFE.io** node is now node version 2 and only version 2. Workflows built with 0.1 must replace each NFE.io node by a new one. A node saved by 0.1 stops the execution with "This node was created with version 0.1 of n8n-nodes-nfe" and sends nothing to NFE.io.
- Service invoices use the NFS-e API V3 instead of V1. CPF and CNPJ values come back as strings.
- **Issue** has new fields: borrower by fields or JSON, optional groups for ISS, federal withholdings and the tax reform (IBS/CBS). The 0.1 fields `borrowerSource`, `borrowerData`, `taxation`, `withholdings` and `advancedOptions` no longer exist.
- **Issue** waits for the city to authorize the invoice by default (60 seconds, up to 300) and returns the authorized invoice. A rejected invoice fails the node; a timeout returns the invoice with `waitTimedOut: true`.
- **Issue** always sends an External ID (yours or one created by the node). An External ID that already exists returns that invoice with `alreadyExisted: true`.
- Operations that return invoices or companies return **Simplified** output by default. Choose **Raw** for the full object.
- **Download PDF** and **Download XML** return binary files.
- The **Company** field is a list of your companies (or an ID) instead of free text.

### Added

- **NFE.io Trigger** node: starts a workflow from NFE.io webhook events (every event type of the API or All Events), with an optional company filter and signature check. The webhook is registered and removed by the node. After the node replaces its webhook, deliveries signed with the previous secret are accepted on the same URL for 5 minutes (NFE.io keeps signing with it for a short time).
- Tax reform group (IBS/CBS) in **Issue**: Operation Indicator and Classification Code, with optional overrides and recipient. NFE.io calculates IBS and CBS.
- **Download Cancellation XML** operation (national environment).
- **Company** resource: Get and Get Many.
- **Lookup** resource: company by CNPJ (numeric and alphanumeric), state registration, address by postal code (billable, need the Data API Key) and IBGE city code by postal code (free).
- **Data API Key** field in the NFE.io API credential, used only for the lookups.
- **Output** option (Simplified, Raw, Selected Fields).
- **Cancel** can wait for the cancellation.
- Get Many filters by accrual date and creation date.
- Safe issue: after a timeout, network failure or 5xx answer, the node looks for the invoice by External ID and never sends it again.
- Error messages with the NFE.io Request ID.
- Example workflows in `examples/`.

### Changed

- Taxes are sent only when you add them. Otherwise NFE.io calculates them from the company settings.
- The credential test calls `GET https://api.nfse.io/v2/companies`.
- Requests have finite timeouts. Read requests are retried on network failures, 429 and 502–504; issue, cancel, email and the billable lookups are never retried automatically.
- Built with `@n8n/node-cli` and checked by the n8n community package scanner. Published from GitHub Actions with npm provenance.

### Fixed

- **Issue** sent every tax field, including the ones left at 0, which replaced the automatic tax calculation.
- **Get by External ID** failed for every ID.
- **Get Many** returned one item with the first page only.
- **Download PDF** returned a corrupted PDF as text.

### Removed

- Node version 1 of the NFE.io node.

## [0.1.0] - 2026-03-01

### Added

- Initial release of the **NFe.io** community nodes for n8n.
- `NFe.io` node with **Service Invoice** resource.
- Support for the following operations against the NFe.io API:
	- **Issue** a new service invoice (NFS-e).
	- **Get** a service invoice by ID.
	- **Get Many** service invoices for a company.
	- **Get by External ID**.
	- **Cancel** a service invoice.
	- **Download PDF** of a service invoice.
	- **Download XML** of a service invoice.
	- **Send Email** with the service invoice to the borrower.

[0.3.0]: https://github.com/nfe/n8n-nodes-nfe/compare/0.2.1...0.3.0
[0.2.1]: https://github.com/nfe/n8n-nodes-nfe/compare/0.2.0...0.2.1
[0.2.0]: https://github.com/nfe/n8n-nodes-nfe/compare/v0.1.0...0.2.0
[0.1.0]: https://github.com/nfe/n8n-nodes-nfe/tree/v0.1.0
