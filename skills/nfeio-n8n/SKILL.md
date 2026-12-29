---
name: nfeio-n8n
description: "Build, review and fix n8n workflows that use the NFE.io nodes (npm package n8n-nodes-nfe) to issue and manage Brazilian service invoices (NFS-e). Use this skill whenever a request combines n8n with NFE.io, NFS-e, nota fiscal, emitir nota, nota de serviço, cancelar nota, baixar PDF or XML of an invoice, webhook of invoice events, or CNPJ and CEP lookups, even when the user does not name the package. Also use it when a workflow JSON has nodes of type n8n-nodes-nfe.nfe, nfeTool or nfeTrigger, when an n8n AI Agent must issue invoices, and when an n8n tool says that the NFE.io node was not found. It has the exact node types, parameter names, ready workflows and a checker script. Not for the NFE.io SDKs (Node.js, PHP, Ruby, Python) or for issuing NF-e, NFC-e or CT-e."
---

# NFE.io nodes for n8n

The package `n8n-nodes-nfe` adds an action node (**NFE.io**) and a trigger (**NFE.io Trigger**) to n8n. This skill was written for version 0.3.1.

Two things make this package different from most nodes:

- **Issue sends a real fiscal document.** A wrong workflow can bill a customer twice, or issue an invoice with the wrong tax code. Undoing it needs a cancellation that the city can refuse.
- **It is a community node.** Node catalogs and validators (for example the `n8n-mcp` server) may answer "node not found". That says nothing about the user's n8n. Use the names in this skill, and do not replace the node with HTTP Request because a catalog does not know it.

## Workflow

1. Find out what the user wants to happen and where the data comes from.
2. Collect what only the user knows (next section).
3. Start from the closest file in `assets/` (see [Ready workflows](#ready-workflows)).
4. Take parameter names from [references/parameters.md](references/parameters.md). A name in the wrong place is ignored by n8n without an error.
5. Run the checker on the JSON and fix what it reports:
   ```bash
   node <skill folder>/scripts/check-workflow.mjs workflow.json
   ```
6. Deliver the workflow with the [handover list](#handover).

## Do not invent fiscal data

These values depend on the company, the city and the service. You cannot derive them, and a plausible guess becomes a wrong invoice. Ask the user, or leave a visible placeholder such as `REPLACE_CITY_SERVICE_CODE` and list it in the handover. When the user does not know a code, the person to ask is their accountant.

| Value | Parameter |
|---|---|
| NFE.io company ID | `companyId` |
| Service code of the city (required) | `cityServiceCode` |
| LC 116 item, NBS code, CNAE | `additionalFields.federalServiceCode`, `nbsCode`, `cnaeCode` |
| Tax reform codes (cIndOp and cClassTrib) | `taxReform.operationIndicator`, `taxReform.classCode` |
| ISS rate, withholdings, taxation type | `issTaxes`, `federalWithholdings` |

Taxes are optional. Leave `issTaxes` and `federalWithholdings` out unless the user gives the values: NFE.io then calculates them from the company settings, and a value you send replaces that calculation.

## Node identity

| Use | `type` | `typeVersion` |
|---|---|---|
| Action node | `n8n-nodes-nfe.nfe` | `2` |
| Tool of an AI Agent | `n8n-nodes-nfe.nfeTool` | `2` |
| Trigger | `n8n-nodes-nfe.nfeTrigger` | `1` |

Version 1 of the action node belongs to an old package and stops with an error.

Every node uses the credential `nfeApi`:

```json
"credentials": { "nfeApi": { "name": "NFE.io account" } }
```

The API key lives only in the n8n credential. Never ask for it in the chat and never write it in the JSON. The user creates the credential in n8n: see [references/setup-and-errors.md](references/setup-and-errors.md) for the key type and permissions.

The company is always a locator object. Prefer the `id` mode: the list needs an extra permission.

```json
"companyId": { "__rl": true, "mode": "id", "value": "={{ $json.companyId }}" }
```

## Issue an invoice

```json
{
  "type": "n8n-nodes-nfe.nfe",
  "typeVersion": 2,
  "parameters": {
    "resource": "serviceInvoice",
    "operation": "issue",
    "companyId": { "__rl": true, "mode": "id", "value": "REPLACE_COMPANY_ID" },
    "cityServiceCode": "REPLACE_CITY_SERVICE_CODE",
    "description": "={{ $json.description }}",
    "servicesAmount": "={{ $json.amount }}",
    "borrowerInput": "fields",
    "borrowerName": "={{ $json.customer.name }}",
    "borrowerFederalTaxNumber": "={{ $json.customer.taxNumber }}",
    "borrowerDetails": { "email": "={{ $json.customer.email }}" },
    "additionalFields": { "externalId": "={{ 'order-' + $json.orderId }}" },
    "waitForAuthorization": true,
    "waitTimeout": 120
  }
}
```

The borrower is the customer. The node detects person or company from the CPF or CNPJ, and accepts it with or without punctuation. The city can require the customer's address: when the source has it, send it in `borrowerDetails`, and when it does not, say so in the handover.

### Always set the External ID

`additionalFields.externalId` is what prevents a second invoice for the same sale. Issuing again with the same ID returns the invoice that exists, with `alreadyExisted: true`. Without it, the node creates an ID that changes on every execution, so a retry or a repeated webhook issues again.

- Build it only from data of the sale: order number, charge ID, `<contract>-<billing month>`. Never from `$execution.id`, the current time, a random value or the item index.
- Up to 128 characters, without `/` or `\`.
- After a refusal, the ID stays with the refused invoice. The corrected invoice needs a new one, for example `order-1001-r2`.
- In `issue` it goes inside `additionalFields`. At the top level it is ignored. Only `getByExternalId` has it at the top level.

### Handle the three results

The city authorizes the invoice after NFE.io accepts it, in seconds or minutes. With `waitForAuthorization: true` (default) the node waits up to `waitTimeout` seconds (60 by default, at most 300).

| Result | What leaves the node | What to do |
|---|---|---|
| Authorized | `flowStatus: "Issued"`, `waitTimedOut: false` | Download the PDF, send it, save the number |
| Not answered in time | The invoice without authorization, `waitTimedOut: true` | Do not issue again. Read it later with `get`, or follow the trigger |
| Refused by the city | The node fails with the reason | Warn someone. Fix the data and issue with a new External ID |

Put an If on `{{ $json.flowStatus }}` equal to `Issued` before anything that needs an authorized invoice. `status` is not enough: it can read `Issued` before the PDF is ready.

**Failed items:** use `"onError": "continueRegularOutput"` when one bad item must not stop the others. Each failed item becomes `{ "error": "...", "description": "..." }`, which the same If sends to the false branch.

`continueErrorOutput` sends them to a second output instead, with the input fields plus `error` and `message` (the reason). It needs version 0.3.1 or later: in older versions failed items leave through the success output, as if they had worked. When you do not know the installed version, use `continueRegularOutput`.

The output is **Simplified** by default: `id`, `externalId`, `number`, `status`, `flowStatus`, `flowMessage`, `issuedOn`, `servicesAmount`, `borrowerName`, `borrowerFederalTaxNumber`. For other fields use `"output": "raw"`, or `"output": "selected"` with `"fields": "number,borrower.email"`.

Download operations return a binary field (`data` by default) and drop the invoice fields. Read them from the earlier node: `{{ $('Issue NFS-e').item.json.number }}`. The nodes never return a public link to the PDF. To find the file later, save the invoice `id` and download it again.

## Ready workflows

Copy the closest one and change it. They are complete, importable and tested.

| File in `assets/` | Pattern |
|---|---|
| `issue-nfse-from-paid-order.json` | One sale at a time: webhook, checks, issue and wait, PDF by email, problems to finance |
| `issue-nfse-monthly-billing.json` | Many invoices: Google Sheets as the queue, issue without waiting, result written by the trigger |
| `follow-up-issued-and-refused-nfse.json` | React to the answer of the city: PDF to the customer, refusals to the team |
| `ai-agent-invoice-assistant.json` | AI Agent with NFE.io tools and human approval before issuing |

They keep the values to replace in a **Settings** node. Do the same in new workflows: the user changes one place.

Read [references/recipes.md](references/recipes.md) to choose between waiting and the trigger, to combine these files, to cancel invoices, to use the lookups and to build AI Agent tools.

## Rules that save money and trouble

- **Lookups of CNPJ, state registration and CEP address are billed per call.** Call them once per value, never with `retryOnFail`, and tell the user. `getCityCode` (IBGE city code from a CEP) is free.
- **An AI Agent must not issue or cancel alone.** Use the type `nfeTool`, put a human review node between the tool and the agent, and write the company and the fiscal codes in the tool.
- **NFE.io webhooks belong to the whole account.** Set the company in the trigger, or the workflow also starts for the other companies.
- **Do not run a workflow to "test" it without asking.** A test run issues a real invoice. Suggest a test company of the account.

## Handover

End with a short list, in the language of the user:

1. Every placeholder to replace, and who knows the value.
2. Credentials to create, and the permissions the API key needs.
3. That a run issues real invoices, so the first run should use a test company.
4. What happens to an invoice that is refused or not answered in time.
5. For a trigger: n8n must have a public HTTPS address, and the workflow must be active.
