(() => {
  const root = document.documentElement;
  const isValidTheme = (value) => value === 'light' || value === 'dark' || value === 'system';

  let storedTheme = null;
  try {
    storedTheme = localStorage.getItem('color-theme');
  } catch (error) {
    // Ignore storage errors to keep startup resilient.
  }

  const preferredTheme = isValidTheme(storedTheme) ? storedTheme : 'system';
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const resolveTheme = (themeMode) => {
    if (themeMode === 'dark') {
      return 'dark';
    }
    if (themeMode === 'light') {
      return 'light';
    }
    return mediaQuery.matches ? 'dark' : 'light';
  };

  const applyResolvedTheme = () => {
    const resolvedTheme = resolveTheme(preferredTheme);
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedTheme);
    root.style.colorScheme = resolvedTheme;

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', resolvedTheme === 'dark' ? '#0d0d0d' : '#ffffff');
    }

    return resolvedTheme;
  };

  const resolvedTheme = applyResolvedTheme();

  if (preferredTheme === 'system') {
    const onSystemThemeChange = () => {
      let latestThemePreference = null;
      try {
        latestThemePreference = localStorage.getItem('color-theme');
      } catch (error) {
        // If storage is unavailable, keep following system for startup resilience.
      }

      if (latestThemePreference === 'system' || latestThemePreference === null) {
        applyResolvedTheme();
      }
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onSystemThemeChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(onSystemThemeChange);
    }
  }

  const loadingContainerStyle = document.createElement('style');
  const backgroundColor = resolvedTheme === 'dark' ? '#0d0d0d' : '#ffffff';
  loadingContainerStyle.textContent = `
    #loading-container {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 100vh;
      background-color: ${backgroundColor};
    }
  `;
  document.head.appendChild(loadingContainerStyle);
})();
