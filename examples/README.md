# Example workflows

Workflows you can import into n8n to use the NFE.io nodes. They need the `n8n-nodes-nfe` package, version 0.3.1 or later, on n8n Cloud or self-hosted n8n (see the [main README](../README.md#installation)).

To import one: download the JSON file, then in n8n open **Workflows > Create workflow**, open the **...** menu and choose **Import from File** (or copy the file content and paste it on the canvas).

Each workflow has its instructions on the canvas, in the yellow note. Credentials are referenced by name only: after the import, open each node with a credential warning and select or create the credential. The values to replace are in the **Settings** node, and in **NFE.io Trigger** when the workflow has one.

| File | What it does | Accounts besides NFE.io |
|---|---|---|
| [`issue-nfse-from-paid-order.json`](issue-nfse-from-paid-order.json) | Receives a paid order by webhook, issues an NFS-e with the tax reform group (IBS/CBS), waits for the city and emails the PDF to the customer. Missing data, a refusal or a delay goes to the finance team | Gmail |
| [`issue-nfse-monthly-billing.json`](issue-nfse-monthly-billing.json) | Issues one NFS-e per row of a Google Sheet every month, and writes the invoice number or the refusal reason in the row when the city answers | Google Sheets, Gmail |
| [`follow-up-issued-and-refused-nfse.json`](follow-up-issued-and-refused-nfse.json) | Follows every NFS-e of the company, from any system: emails the PDF of the authorized ones to the customer and reports refusals and delivery failures on Telegram | Gmail, Telegram |
| [`ai-agent-invoice-assistant.json`](ai-agent-invoice-assistant.json) | A chat agent that finds invoices, looks up a CNPJ and issues an NFS-e only after a person approves the values in the chat | OpenAI |

## Before you run them

- **Issuing is real.** Every successful run of the Issue operation sends a fiscal document to the city. Start with a test company of your NFE.io account.
- **Service and tax codes** (`cityServiceCode`, `federalServiceCode`, `nbsCode`, `operationIndicator`, `classificationCode`): ask your accountant. The examples have placeholders and do not suggest values.
- **External ID**: every example builds it from your data (order number, or contract and month), so running the same sale again returns the invoice that already exists. After a refusal, the corrected invoice needs a new one.
- **Workflows with the NFE.io Trigger**: n8n must be reachable over public HTTPS, because NFE.io calls the webhook URL when the trigger registers it.
- **AI agent**: the model is yours, and you pay for its use. The CNPJ lookup is billable and needs a v2 API Key with the lookup permissions (or the Data API Key of a v1 account). An agent can call it more often than you expect.
- **Emails to customers** are in English. Translate them in the Gmail nodes.

## How they were tested

Imported in self-hosted n8n 2.43.7 and run through every branch, with simulated NFE.io, Google, Telegram and OpenAI services: repeated webhooks and events, missing data, invalid CPF, refusal, delay, missing PDF, email failure, and approval and decline in the n8n chat. No real invoice was issued in these tests.

## Images

### Paid order

![Workflow that issues an NFS-e for a paid order](images/issue-nfse-from-paid-order.png)

### Monthly billing

![Workflow that issues the NFS-e of a monthly billing run](images/issue-nfse-monthly-billing.png)

### Follow-up

![Workflow that follows authorized and refused NFS-e](images/follow-up-issued-and-refused-nfse.png)

### AI agent

![AI agent that finds and issues NFS-e](images/ai-agent-invoice-assistant.png)

## Changing an example

The four examples follow the [template guidelines of n8n](https://docs.n8n.io/contribute/create-templates/submission-guidelines): one yellow overview note with **How it works** and **Setup** (100 to 300 words), white section notes under 50 words, placeholders instead of real values and no pinned data. The unit tests check these rules. When you move or rename nodes, update the image too.
