# Giky API Saved Catalog Review for TypingMind

Compare one model's recorded rates across two saved [Giky API](https://gikyapi.com/) catalog snapshots before approving an image or video budget. The tool keeps a separate input-image fee visible.

Import this public repository with the GitHub option in the [TypingMind plugin manager](https://docs.typingmind.com/plugins/share-import-plugins). Attach an older and a newer catalog JSON file and specify the exact model slug. For a simple check, attach the synthetic [older snapshot](fixtures/previous.json) and [newer snapshot](fixtures/current.json) and ask to compare `synthetic-product-demo`.

The synthetic base rate moves from `0.250000` to `0.280000` USD/second. The newer input-image fee is `0.012000`. See the [Giky API documentation](https://gikyapi.com/docs/) for current catalog access and applicable fees.

The function reads the two selected attachment IDs, with a 2 MiB limit for each. It has networking disabled, accepts no credentials and runs no media generation. It rejects ambiguous rate conditions and mismatched currencies. The plugin reports at most 30 changes and includes the total. TypingMind can pass its result to the configured chat model in accordance with the user's settings.

`node --test verify.mjs` runs isolated checks of the published JavaScript and its manifest contract on Node.js 22 or newer. These checks use only synthetic files and do not exercise the TypingMind application or call a model.
