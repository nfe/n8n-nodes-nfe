# Recipes

How to combine the NFE.io nodes. Start from the file in `assets/` named in each recipe.

## Contents

- [Wait or follow the trigger](#wait-or-follow-the-trigger)
- [One sale at a time](#one-sale-at-a-time)
- [Many invoices](#many-invoices)
- [React to events](#react-to-events)
- [Recover a run that failed](#recover-a-run-that-failed)
- [Cancel an invoice](#cancel-an-invoice)
- [Lookups](#lookups)
- [AI Agent tools](#ai-agent-tools)
- [Tax reform (IBS/CBS)](#tax-reform-ibscbs)

## Wait or follow the trigger

| Situation | Choose |
|---|---|
| A few invoices, and the next step needs the number or the PDF now | `waitForAuthorization: true` and an If on `flowStatus` |
| A batch, or a city that takes minutes | `waitForAuthorization: false`, and a second workflow with the NFE.io Trigger |

While the node waits, the n8n execution stays open and the items go one by one. 300 invoices with a 60-second wait can hold it for hours.

The trigger is also the only way to know the result of an invoice that timed out, so a serious integration usually has both.

## One sale at a time

File: `issue-nfse-from-paid-order.json`.

Adapt **Read Order** to the fields of the shop. Issue only when the payment is confirmed: the file has an If on the payment status before the issue node, because most shops send events for every change of an order.

Three paths need a person, and the file sends them to finance: missing data, a refusal (error output of the issue node) and an invoice that timed out (False output of the If).

The External ID stops a second invoice, but not a second email. The file uses **Remove Duplicates** with the invoice ID before the download.

To let NFE.io send the invoice by email instead of building the message, use `sendEmail` with `companyId` and `invoiceId` after the authorization. It needs `borrowerDetails.email` in the invoice.

## Many invoices

File: `issue-nfse-monthly-billing.json`.

- The file uses the Google Sheet as a queue: only rows with an empty `status` are issued, and the row is marked before the issue. A mark written after it can overwrite the answer of the city, which may arrive first.
- The NFE.io Trigger is in the same workflow and writes the number or the refusal reason in the row.
- One item per invoice reaches the issue node. No loop is needed: the node handles the items one by one.
- `waitForAuthorization: false` returns as soon as NFE.io accepts the invoice.
- `"onError": "continueErrorOutput"` keeps the other items going and separates the ones that failed. Without an `onError`, the first item that fails stops the node, and the output of the invoices already issued is lost.
- The External ID uses the contract and the billing month of the source data. Running the batch again returns the invoices that exist.
- The accrual date (competência) is the issue date by default. To bill another month, set `additionalFields.accrualOn` with a date of that month.
- On a second run, an accepted item can have `alreadyExisted: true` and `flowStatus: "IssueFailed"`: it is an invoice refused in the first run. With the wait off it does not fail the node.
- NFE.io limits the request rate. An item with the rate limit error was not issued, and can be sent again with the same External ID.

## React to events

File: `follow-up-issued-and-refused-nfse.json`.

Each event is one item:

```json
{
  "event": "service_invoice.issued_successfully",
  "resource": "service_invoice",
  "action": "issued_successfully",
  "companyId": "...",
  "deliveryId": "...",
  "payload": { "id": "...", "externalId": "...", "number": "...", "borrower": { "name": "..." } }
}
```

Service invoice events:

| Event | Meaning |
|---|---|
| `service_invoice.issued_successfully` | Authorized |
| `service_invoice.issued_failed`, `service_invoice.issued_error` | Refused, or an error while issuing |
| `service_invoice.cancelled_successfully` | Cancelled |
| `service_invoice.cancelled_failed`, `service_invoice.cancelled_error` | The cancellation was refused, or an error |

- The invoice is in `payload`, not at the top: `{{ $json.payload.id }}`, `{{ $json.payload.borrower.name }}`.
- `service_invoice.issued` and `service_invoice.cancelled` exist in the API list, but NFE.io drops them. The specific events are the ones that arrive.
- To read the reason of a refusal, get the invoice with `payload.id` and use `flowMessage`.
- The account can have invoices from other systems. To treat only the ones of this workflow, give the External ID a prefix and test it in `{{ $json.payload.externalId }}`.
- NFE.io can deliver an event again. When a repeat matters (an email, a payment entry), use **Remove Duplicates** with the operation `removeItemsSeenInPreviousExecutions` and `deliveryId`.
- `companyId` can be `null` in events that do not name the company, such as product tax events.
- The trigger also receives NF-e, NFC-e, CT-e and inbound events. The action node has no operations for them.
- n8n registers the webhook when the workflow is activated. It must have a public HTTPS address. Wait two minutes after the first activation before relying on events.

## Recover a run that failed

The node never sends an invoice twice on its own. After a timeout or a network failure it looks for the invoice by External ID for 30 seconds, and then fails with "The issuance outcome is unknown".

With an External ID from the source system, running the same item again is safe. To check first, use `getByExternalId`: it returns no item when nothing is found, unless `failIfNotFound` is `true`.

`retryOnFail` on the issue node is safe with a fixed External ID, but it does not help with a refusal: the same ID returns the same refused invoice.

## Cancel an invoice

`cancel` needs `companyId` and `invoiceId`, and waits for the city by default (`waitForCancellation`). A refusal fails the node. A timeout returns the invoice with `waitTimedOut: true`: the request is still being processed.

Cities have their own deadlines and rules for cancellation. Ask for a confirmation from a person before this step.

## Lookups

| Operation | Returns | Billed |
|---|---|---|
| `getCompanyByCnpj` | Registration data. The default output is `raw`, with the data inside `legalEntity`. `"output": "simplified"` returns the main fields at the top | Yes |
| `getStateRegistration` | State registrations of a CNPJ in one state (`state` is required) | Yes |
| `getAddress` | Address of a CEP | Yes |
| `getCityCode` | `postalCode`, `code` (IBGE) and `name` | No |

The node checks the CNPJ digits and the CEP before calling, so an invalid value costs nothing. Remove repeated values before a billed lookup, and save the result when the same customer comes back every month.

`getCityCode` drops the other fields of the item. Read them from the earlier node with `{{ $('Node Name').item.json... }}`.

## AI Agent tools

File: `ai-agent-invoice-assistant.json`.

- The type is `n8n-nodes-nfe.nfeTool`, connected to the agent with `ai_tool`. With the type of the action node, the agent stops with "Node does not have a `supplyData` method defined". Each tool node runs one operation.
- The model fills a field with `={{ $fromAI('invoiceId', 'NFE.io ID of the service invoice', 'string') }}`.
- Write the company ID, the city service code and the tax codes in the tool. The model must not choose them.
- For `issue` and `cancel`, connect the tool to a human review node, and the review node to the agent. In the file it is **Ask for Approval** (`@n8n/n8n-nodes-langchain.chatHitlTool`), which needs the n8n Chat Trigger. For another channel, use the review node of that channel.
- In the approval message, write each value: `{{ $tool.parameters.amount }}`. The whole `{{ $tool.parameters }}` shows `[object Object]`, and the person approves without seeing the invoice. Set `approvalOptions.values.approvalType` to `double` to have a Decline button.
- The External ID must come from the user's system. Ask for it in the system message: a value invented by the model does not prevent a duplicate.
- Say in the system message that the CNPJ lookup is billed and when to use it.
- Keep `output` on `simplified`, so the model reads only the main fields.

## Tax reform (IBS/CBS)

Fill `taxReform.operationIndicator` (cIndOp) and `taxReform.classCode` (cClassTrib), six digits each. One without the other fails. NFE.io calculates IBS and CBS.

The operation indicator decides which address the invoice needs. Indicators based on the customer's address need the address in `borrowerDetails`: `street`, `number`, `district`, `postalCode`, `state`, `cityName` and `cityCode` (IBGE, free from `getCityCode`).

Both codes come from the user or the accountant. Tables: <https://nfe.io/docs/documentacao/reforma-tributaria/conceitos-funcionais/tabelas-de-referencia/tabela-referencia-indicador-operacao/>
