(() => {
  const editorForm = document.querySelector("#homepage-editor-form");
  if (!editorForm) {
    return;
  }

  const tabButtons = Array.from(document.querySelectorAll("[data-inspector-tab]"));
  const tabPanels = Array.from(document.querySelectorAll("[data-inspector-panel]"));
  const setInspectorTab = (name) => {
    tabButtons.forEach((button) => {
      const selected = button.dataset.inspectorTab === name;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
    });
    tabPanels.forEach((panel) => {
      panel.hidden = panel.dataset.inspectorPanel !== name;
    });
  };

  tabButtons.forEach((button) => {
    button.addEventListener("click", () => setInspectorTab(button.dataset.inspectorTab));
  });

  document.querySelectorAll("[data-editor-section]").forEach((link) => {
    link.addEventListener("click", (event) => {
      const target = document.getElementById(link.dataset.editorSection);
      if (!target) {
        return;
      }
      event.preventDefault();
      setInspectorTab(target.id === "edit-appearance" ? "appearance" : "content");
      target.open = true;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  document.querySelectorAll("[data-preview-width]").forEach((button) => {
    button.addEventListener("click", () => {
      const frame = document.querySelector("[data-preview-frame]");
      if (!frame) {
        return;
      }
      const isMobile = button.dataset.previewWidth === "mobile";
      frame.classList.toggle("is-mobile", isMobile);
      document.querySelectorAll("[data-preview-width]").forEach((option) => {
        option.classList.toggle("active", option === button);
      });
    });
  });

  const sponsorGroups = document.querySelector("#sponsor-groups-editor");
  const addSponsorGroup = document.querySelector("#add-sponsor-group");
  const sponsorTemplate = document.querySelector("#sponsor-group-template");
  if (sponsorGroups && addSponsorGroup && sponsorTemplate) {
    let nextGroupIndex = Number(window.homepageEditorSettings?.draftGroupCount || 0);
    addSponsorGroup.addEventListener("click", () => {
      const markup = sponsorTemplate.innerHTML.replaceAll("__INDEX__", String(nextGroupIndex));
      sponsorGroups.insertAdjacentHTML("beforeend", markup);
      nextGroupIndex += 1;
    });
  }

  const publishForm = document.querySelector("#homepage-publish-form");
  publishForm?.addEventListener("submit", (event) => {
    if (!window.confirm("Publish these homepage changes for everyone to see?")) {
      event.preventDefault();
    }
  });

  const revertForm = document.querySelector("#homepage-revert-form");
  revertForm?.addEventListener("submit", (event) => {
    if (!window.confirm("Discard the homepage draft and restore the published version?")) {
      event.preventDefault();
    }
  });
})();
