# AI-Enabled Embeddable Rich Text Editor

## Product specification

**Status:** Initial product definition  
**Product type:** Embeddable rich text editor for web applications  
**Working name:** AI Editor

**Foundation decision:** Build on Tiptap's open-source editor and StarterKit. Build the product's advanced capabilities on top of that foundation without paid Tiptap add-ons or hosted editor services.

## 1. Product summary

AI Editor is a reusable rich text editor that web application teams can add to their products. It provides document editing, familiar formatting and insertion tools, configurable numbering, reviewable tracked changes, and an AI chat that can work with a user's selected text or the wider document when allowed.

The host application owns documents, persistence, user accounts, and document history. The editor provides the editing experience and communicates document changes to the host. AI connections are configurable by the integrating application, so a product can connect a provider such as Anthropic Claude or OpenAI ChatGPT using its chosen API credentials.

## 2. Problem and opportunity

Web products often need a capable document editor but do not want to build and maintain formatting, tables, lists, review tools, and AI interactions from scratch. Existing editor components may provide a foundation, but product teams still need a cohesive editing experience, a host-controlled integration model, and AI assistance that can propose changes without silently replacing a user's work.

AI Editor brings those capabilities together in a reusable product that can be embedded in different web applications and tailored to their needs.

## 3. Product goals

- Let users create and edit structured, formatted documents inside a host web application.
- Make common editing and insertion actions easy to discover.
- Let users ask AI about selected text and use AI to propose document edits.
- Show AI-proposed edits clearly and let users accept or reject them.
- Support familiar lists and configurable numbering patterns such as `[0001]`, `[0002]`.
- Give host applications control of document storage, identity, and save behavior.
- Make the editor reusable across web applications through a consistent integration experience.
- Use Tiptap's open-source editor foundation without relying on paid Tiptap add-ons or hosted editor services; build this product's advanced features itself and review the licenses of added dependencies.

## 4. Non-goals for the initial product definition

- Providing a standalone cloud document storage service.
- Replacing the host application's account, permissions, or billing systems.
- Committing AI-generated document changes without user review.
- Defining a single mandatory AI provider.
- Promising compatibility with every feature or file format of Microsoft Word or Google Docs.

## 4.1 Cost and licensing constraint

The editor product must not require a paid Tiptap plan, paid Tiptap extension, or paid editor-hosting service to deliver its core features. Tiptap's open-source editor and StarterKit are the foundation. Features such as tracked suggestions, custom numbering, and Word/PDF export are to be implemented in this product or through independently reviewed open-source dependencies. Review the license and maintenance status of each dependency before adopting it.

AI provider API usage is a separate operating cost. Claude and OpenAI API requests may be billed by the provider; an API key does not make those services free. The host application must opt in and manage its own provider account and usage. If the product must have zero AI inference spend as well, it needs an optional local or self-hosted model integration, with its hardware and operations requirements made clear.

The open-source Tiptap editor does not require a Tiptap secret key or account. Keys used for optional AI providers are separate and must be handled by the host application's server-side integration.

## 5. Users and customers

### End users

People who write, edit, review, and format content within a web application. They may be preparing reports, proposals, notes, structured business documents, or other content managed by the host product.

### Integrating product teams

Web application developers and product teams that need to embed an editor, connect it to their own document storage, and configure available editing and AI capabilities.

## 6. Product principles

1. **The host owns the document.** The host app controls saving, loading, identity, and access rules.
2. **AI changes are reviewable.** AI can answer questions directly, but document edits are presented as suggestions until accepted.
3. **Selection is meaningful context.** When text is selected, users can ask about that passage or request a proposed edit to it.
4. **Structured content stays editable.** Tables, lists, figures, and formulas are document content, not merely visual decoration.
5. **The embedding experience is consistent.** A host should be able to add the editor and connect its own services without recreating the editing interface.
6. **The editor foundation stays open source.** Advanced product features are built on Tiptap's open-source core without a paid Tiptap dependency.

## 7. Core user experience

### 7.1 Editing a document

The user opens a document in the host application. The editor presents the document canvas, formatting controls, and insertion options. Users can type, select text, format content, create lists, insert structured content, and continue editing while the host application manages persistence.

The editor should indicate the current document state where the host supplies that information, such as saving, saved, or a save problem. It should not claim that a document is saved until the host confirms it.

### 7.2 Asking AI about selected text

The user selects a passage and opens AI chat. The selected passage is included as the primary context for the request. The user can ask questions such as what a passage means, request a summary, or ask for a rewrite. The editor makes it clear which passage is in context and allows the user to send a follow-up request.

For an answer or explanation, AI responds in chat without altering the document. For a requested rewrite or other edit, AI returns a proposed change that the user can review and accept or reject.

### 7.3 Asking AI about the document

When no text is selected, the user can ask a general question or request help with the document. The host application can configure what document context is available to the AI. The editor should communicate when the request uses selected text, the whole document, or no document content.

### 7.4 Reviewing suggested changes

AI-proposed edits are shown as tracked suggestions in the document. Added text and removed or replaced text are visually distinguishable and associated with a review control. Users can accept or reject an individual suggestion. The editor should also support accepting or rejecting all pending suggestions when the host enables that action.

Accepting a suggestion applies it to the document. Rejecting a suggestion removes the proposed edit and retains the prior content. A suggestion must not be silently applied merely because the AI response completed.

The host application remains responsible for persisting the resulting document and any change history it chooses to retain.

## 8. Functional requirements

### 8.1 Rich text editing and formatting

The editor must support:

- Typing, selection, copy, cut, paste, undo, and redo.
- Paragraphs and headings.
- Bold, italic, underline, and strikethrough.
- Text alignment and indentation.
- Links and text styling, with the exact style options configurable by the product.
- Block quotes and code content where enabled by the host.
- Bulleted and numbered lists, including nested lists.
- Keyboard-accessible editing and formatting controls.

### 8.2 Insert menu and structured content

An insert menu should provide the enabled content types in a discoverable location. The initial product should account for:

- Tables, including adding and removing rows and columns.
- Images or figures, including a host-defined method for providing or uploading image content.
- Links.
- Page breaks or equivalent layout markers where supported by the host's document format.
- Mathematical formulas and common symbols.
- Other host-provided insertion actions through an extension point.

The product should define how inserted content is selected, edited, moved, and removed. The host may supply the actual file upload, media storage, or formula rendering service.

### 8.3 Exporting documents

Users must be able to export the current document as:

- **Microsoft Word (`.docx`)**, so the document can continue to be edited in Word-compatible applications.
- **PDF (`.pdf`)**, so the document can be shared or printed with its layout preserved.

Exports should preserve document text, headings, paragraph formatting, lists and numbering, tables, links, and supported images or figures as closely as the target format allows. Custom numbering such as `[0001]` should appear with its configured format and sequence. Formulas should remain readable in both export formats; where an editable formula cannot be represented, the export should retain a legible visual rendering.

Export should use the current document content, including accepted changes. Pending suggestions should not be silently treated as accepted: before export, the product should either export the accepted document state and omit unresolved suggestions, or offer a clear choice to include review markup where the target format supports it. The exact default for pending suggestions remains an open product decision.

The host application owns the document, so the editor must provide a way for the host to initiate or receive an export without taking ownership of document persistence. The product should define whether export is handled by the editor package or delegated to a host-provided export service.

### 8.4 Numbering and lists

Users must be able to create ordered lists and configure numbering patterns beyond the default `1, 2, 3` sequence.

For example, a user can configure a sequence displayed as `[0001]`, `[0002]`, `[0003]`. The sequence should behave as a real ordered list: inserting or removing an item updates subsequent numbers, and changing list structure preserves the sequence rules.

At minimum, numbering configuration should cover:

- Number style or format, including decimal numbering and other common styles.
- A format pattern with prefix and suffix, such as `[` and `]`.
- Starting value.
- Minimum digit width or zero-padding, such as four digits.
- Continue a prior sequence or restart at a selected value.
- Indentation and alignment of the number and list text.
- Nested list levels and their respective formats.

The exact initial preset list and the level of user access to advanced list settings are product decisions to confirm. The default experience should remain simple, while allowing advanced configuration when requested.

### 8.5 AI chat and editing

The AI experience must:

- Allow users to ask a question about selected text.
- Allow follow-up questions within the active chat context.
- Provide document-level assistance when permitted by host configuration.
- Support requests to rewrite, shorten, expand, clarify, or otherwise revise selected text.
- Present generated document edits as reviewable suggestions.
- Clearly distinguish an informational answer from a proposed document change.
- Let the host configure available AI providers and capabilities.
- Handle provider errors and unavailable credentials with a clear user-facing message.

The AI experience must not disclose document content to a provider unless that content is included in a request authorized by the host configuration and user action.

### 8.6 Change tracking and review

The editor must display proposed insertions, deletions, and replacements as highlighted changes. Users must be able to accept or reject suggestions. Review state should be available to the host so it can save, audit, or transform it according to its own product rules.

The initial requirement is AI-generated suggestions. Whether users can also enable a full Word-style review mode that tracks every manual edit is an open decision.

### 8.7 Host application integration

The editor should be designed as an embeddable JavaScript editor package/component. The host application should be able to:

- Mount the editor in a page or application view.
- Provide an existing document and receive document updates or save requests.
- Control when and how content is saved.
- Provide the current user and relevant permissions where needed.
- Configure editor features and available insert actions.
- Configure AI providers and the services used to call them.
- Receive change-tracking and review events.
- Initiate document export or provide an export service.
- Apply its own styling and product branding within supported customization boundaries.
- Handle media upload and persistence through host-provided behavior.

The product should also evaluate an iframe integration for teams that need stronger isolation or simpler cross-framework embedding. The JavaScript package/component is the recommended primary integration direction; an iframe is a possible additional distribution option, not a required first release feature.

The integration must work with the open-source editor foundation and must not require a paid Tiptap account or paid Tiptap service.

## 9. Host and AI provider responsibilities

### Host application responsibilities

- Store and retrieve documents.
- Define authentication, authorization, and access to documents.
- Decide when updates are persisted and report save status to the editor.
- Configure which AI providers are available.
- Establish the credential-handling approach for AI calls.
- Define how uploaded images and other media are stored.
- Decide what document history or audit record to retain.

### AI integration responsibilities

The editor should support a provider integration boundary so the host can select among providers such as Anthropic Claude, OpenAI ChatGPT, or another compatible service. The product should not assume that every provider has identical capabilities, model names, pricing, or context limits. The host should be able to configure the provider and model it makes available. Provider API charges are separate from the editor and are paid by the host's provider account; the product itself must not bundle a paid AI service as a requirement.

The host application must keep privileged provider credentials out of browser code and make provider calls through a server-side integration or another secure host-controlled service. The editor package must not require users to paste a provider secret into client-side editor settings.

## 10. Product quality requirements

- The editor should remain responsive during ordinary editing and while an AI request is in progress.
- AI requests should show a pending state and allow the user to understand whether a request completed or failed.
- Keyboard users should be able to reach and operate core editing, insertion, chat, and review actions.
- Selection context should be preserved or clearly re-established when moving between the document and AI chat.
- The host should be able to disable AI or individual insertion features.
- The editor should communicate errors without losing the user's current unsaved editing state.
- The product should document supported browsers, content types, and limitations before release.

## 11. Success measures

Initial product success can be evaluated through:

- Time for an integrating team to embed the editor and connect document load/save behavior.
- Percentage of AI rewrite suggestions accepted, rejected, or edited before acceptance.
- Successful completion rate for selected-text AI requests.
- Frequency of use of tables, figures, formulas, and custom numbering.
- Frequency of save failures or content loss reports.
- Accessibility feedback and completion of core tasks using keyboard navigation.

The product team should establish baselines and target values before a public launch.

## 12. Decisions still open

1. Does tracked change mode cover only AI suggestions, or should it track all manual edits as Word does?
2. Should review suggestions support authorship, timestamps, comments, and batch review filters?
3. What exact numbering formats and list-style controls belong in the first release?
4. What document representation and import/export formats must be supported?
5. Should the first release include a local/self-hosted AI option for hosts that require zero provider API spend?
6. Which formula input and rendering formats are required initially?
7. Is iframe embedding needed in the first release, in addition to the recommended JavaScript package/component?
8. Which browsers, frameworks, and accessibility conformance targets are required for launch?
9. Should exports include unresolved suggestions as review markup, or export only the accepted document state?

## 13. Initial release shape

The first product release should deliver the core embeddable editing experience using Tiptap's open-source foundation, host-managed persistence, essential rich text formatting, tables and other agreed insert types, product-built configurable ordered numbering, product-built Word and PDF export, selected-text AI chat through host-configured providers, and product-built reviewable AI suggestions with accept/reject actions. It must not depend on paid Tiptap extensions or services.

The product team should prioritize these capabilities together as a coherent editor experience. Additional integrations, advanced collaboration, full document import/export fidelity, and broader review workflows can be scheduled after the target host applications and their requirements are confirmed.

## 14. Confirmed product decisions

- Use Tiptap's open-source editor and StarterKit as the editing foundation.
- Build the product's own UI and custom capabilities on top of that foundation.
- Do not require paid Tiptap extensions, Tiptap Cloud, or another paid Tiptap service.
- Keep document storage and persistence with the host application.
- Integrate AI providers through host-configured connections; do not put provider secrets in browser code.
- Show AI document edits as highlighted suggestions that users can accept or reject.
- Include Word and PDF export in the product scope.
- Support Word-like custom ordered-list formats, including patterns such as `[0001]`.
