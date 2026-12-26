# DRI project

## Walkthrough: own a feature

1. **Create the project.** In **New project**, pick the issue or the card and choose **DRI project**. Then paste the URL of the root Confluence page of the investigation in **Confluence root page**, which shows under the kinds of project.
2. **Read the dashboard.** The agent writes the summary of the feature, the state of each spec, and the questions left to answer.
3. **Sync Confluence.** In **Confluence pages**, click **Sync now** to copy the page and its subpages. The agent reads the copy.
4. **Check the mockups.** Open the **Mockups** tab to go through the Figma frames, one by one.
5. **Update a page.** Click a page, then **Edit**. When you are done, click **Push to Confluence** and confirm.

![The dashboard of a DRI project, with the Confluence pages](../images/en/dri-dashboard.png)

## Dashboard

- **Feature summary**: what the feature does and for whom.
- **Specs**: each spec item, filled, partial or missing, with where it is specified.
- **Questions left to answer**: the open questions and who can answer each one. The answered ones are folded below.

## Confluence pages

1. Paste the URL of the root page of the investigation and click **Link page**. You can also give it when you create the project. Until devaim has copied a page, you can link another one.
2. devaim copies the page and its subpages into `.devaim/confluence/`, so the agent can read them. Click **Sync now** to refresh the copy.
3. Click a page to read it, then **Edit** to change it. The agent can edit the copied pages too, when you ask it. If you both change the same page, devaim asks which version to keep.
4. A changed page shows **Changed**. Click **Push to Confluence** to publish it. devaim asks you to confirm every push, and never pushes by itself.

If Confluence has a newer version of a page, the page shows **Conflict** and devaim refuses the push. Click **Discard local changes** to get the new version, then apply your changes again.

If a page with local changes is no longer under the linked Confluence page, it stays in the list and shows **Left**. This happens when someone deletes or moves it, for example. devaim cannot push it. Copy the text that you want to keep, then click **Discard local changes**. A page with no local change goes out of the list by itself.

To add an image, paste it in the editor, or click the image button. The next push sends it to Confluence, with its caption:

- The size that you give to a new image in devaim does not go to Confluence, which shows the image at its own size.
- The images that the page already has keep their size and their alignment on Confluence.
- The push also sends the PNG, JPEG, GIF and WebP images that the agent adds or draws again. They must be in the folder of the page, `.devaim/confluence/media/<page id>/`.

A push replaces the page with your version. If the page has Confluence elements that devaim cannot copy, such as macros or Jira links, the confirmation tells you that the push removes them.

## Mockups

When the issue or a Confluence page links to Figma, the **Mockups** tab shows the frames one by one.

![The mockups of a DRI project, frame by frame](../images/en/mockups.png)

- The left column lists the frames, grouped by Figma page.
- Use **←** and **→**, or the arrow keys, to go from one mockup to the next.
- **Actual size** shows the frame at 100%. To scroll it with the keyboard, press Tab until the frame has the focus, then use the arrow keys.
- **Open in Figma** opens the frame in Figma.

Add your Figma personal access token in **Settings → Accounts** first.
