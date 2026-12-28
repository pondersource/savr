import { useEffect } from "react";
import { Button, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { useSnackbar, type SnackbarKey } from "notistack";
import { useTranslation } from "react-i18next";
import { patchArticleMetadata, removeArticle } from "~/utils/article/tools";
import { init, subscribeArticleConflicts } from "~/utils/sync/storage";
import type { ArticleConflict } from "~/utils/sync/articleConflict";

/** Tells people when another device's version of an article replaced theirs. */
const ConflictNotices: React.FC = () => {
  const { t } = useTranslation();
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();

  useEffect(() => {
    const shown = new Map<string, SnackbarKey>();

    const keepMine = async ({ slug, kind, mine }: ArticleConflict) => {
      try {
        if (kind === "deleted-here") {
          await removeArticle(slug);
        } else {
          const { client } = await init();
          await patchArticleMetadata(client, slug, mine);
        }
      } catch (error) {
        console.error(error);
        enqueueSnackbar(t("common.conflict.failed"), { variant: "error" });
      }
    };

    const buttons = {
      changed: t("common.conflict.useMine"),
      "deleted-here": t("common.conflict.deleteAgain"),
      // The text of the article is gone too, so there is nothing whole to put back.
      "deleted-there": null,
    };
    const messages = {
      changed: "common.conflict.changed",
      "deleted-here": "common.conflict.deletedHere",
      "deleted-there": "common.conflict.deletedThere",
    } as const;

    return subscribeArticleConflicts((conflict) => {
      const { slug, title, kind } = conflict;
      const previous = shown.get(slug);
      if (previous !== undefined) closeSnackbar(previous);
      const button = buttons[kind];

      // It stays until it is closed: the change may be hours old by now, and
      // the person may not be looking when it syncs.
      const key = enqueueSnackbar(t(messages[kind], { title }), {
        variant: "warning",
        persist: true,
        action: (key) => (
          <>
            {button && (
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  closeSnackbar(key);
                  void keepMine(conflict);
                }}
              >
                {button}
              </Button>
            )}
            <IconButton
              color="inherit"
              size="small"
              aria-label={t("common.conflict.close")}
              onClick={() => closeSnackbar(key)}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </>
        ),
      });
      shown.set(slug, key);
    });
  }, [t, enqueueSnackbar, closeSnackbar]);

  return null;
};

export default ConflictNotices;
