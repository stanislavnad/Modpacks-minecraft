import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useModpacks } from '../../hooks/useModpacks';
import { getAuthToken } from '../../utils/authStorage';
import { formatFileSize, formatModsTotalSize } from '../../utils/modpackUtils';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import Input from '../ui/Input';
import Select from '../ui/Select';
import styles from './BuilderForm.module.css';

const FALLBACK_VERSIONS = [
  '26.4',
  '26.3',
  '26.2',
  '26.1',
  '1.21.11',
  '1.21.10',
  '1.21.8',
  '1.21.5',
  '1.21.4',
  '1.21.3',
  '1.21.1',
  '1.20.4',
  '1.20.1',
  '1.19.2',
  '1.18.2',
];
const LOADERS = ['Fabric', 'Forge', 'NeoForge', 'Quilt'];

function isUrlInput(value) {
  const trimmed = String(value || '').trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

function BuilderForm() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('id');

  const {
    getModpackById,
    createModpack,
    updateModpack,
    loading,
    error: apiError,
  } = useModpacks({ immediate: false });

  const [versions, setVersions] = useState(FALLBACK_VERSIONS);
  const [title, setTitle] = useState('');
  const [version, setVersion] = useState(FALLBACK_VERSIONS[0]);
  const [loader, setLoader] = useState('Fabric');
  const [mods, setMods] = useState([]);
  const [modInput, setModInput] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [resolvingMod, setResolvingMod] = useState(false);
  const [checkingCompatibility, setCheckingCompatibility] = useState(false);
  const [formError, setFormError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  const hasUserSelectedVersionRef = useRef(false);
  const searchWrapperRef = useRef(null);
  const compatReqIdRef = useRef(0);

  useEffect(() => {
    let isMounted = true;

    fetch('/api/minecraft/versions')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (
          !isMounted ||
          !Array.isArray(data?.versions) ||
          data.versions.length === 0
        ) {
          return;
        }
        setVersions(data.versions);
        if (!editId && !hasUserSelectedVersionRef.current) {
          setVersion(data.versions[0]);
        }
      })
      .catch(() => {
        // Залишаємо резервний список версій
      });

    return () => {
      isMounted = false;
    };
  }, [editId]);

  useEffect(() => {
    if (!editId) return;
    let isMounted = true;

    getModpackById(editId)
      .then((pack) => {
        if (!isMounted || !pack) return;
        hasUserSelectedVersionRef.current = true;
        setTitle(pack.title || '');
        setVersion(pack.version || FALLBACK_VERSIONS[0]);
        setLoader(pack.loader || 'Fabric');
        setMods(Array.isArray(pack.mods) ? pack.mods : []);
      })
      .catch(() => {
        if (isMounted) {
          setFormError('Не вдалося завантажити дані збірки для редагування');
        }
      });

    return () => {
      isMounted = false;
    };
  }, [editId, getModpackById]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        searchWrapperRef.current &&
        !searchWrapperRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    const trimmed = modInput.trim();
    if (trimmed.length < 2 || isUrlInput(trimmed)) {
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      setDropdownOpen(true);
      try {
        const token = getAuthToken();
        const params = new URLSearchParams({
          q: trimmed,
          version,
          loader,
        });
        const response = await fetch(`/api/mods/search?${params.toString()}`, {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        const data = await response.json().catch(() => null);
        if (!controller.signal.aborted && response.ok) {
          setSearchResults(Array.isArray(data?.results) ? data.results : []);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [modInput, version, loader]);

  const versionOptions = useMemo(() => {
    if (!version || versions.includes(version)) {
      return versions;
    }
    return [version, ...versions];
  }, [versions, version]);

  const hasIncompatibleMods = useMemo(
    () => mods.some((mod) => mod?.compatible === false),
    [mods],
  );

  const runCompatibilityCheck = async (
    targetVersion,
    targetLoader,
    currentMods,
  ) => {
    if (currentMods.length === 0) return;

    const reqId = ++compatReqIdRef.current;
    setCheckingCompatibility(true);
    setFormError('');

    try {
      const token = getAuthToken();
      const response = await fetch('/api/mods/check-compatibility', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mods: currentMods,
          version: targetVersion,
          loader: targetLoader,
        }),
      });

      const data = await response.json().catch(() => null);
      if (compatReqIdRef.current !== reqId) return;

      if (!response.ok) {
        throw new Error(
          data?.message || 'Не вдалося перевірити сумісність модів',
        );
      }

      if (Array.isArray(data?.mods)) {
        setMods(data.mods);
      }
      if (
        Array.isArray(data?.addedDependencies) &&
        data.addedDependencies.length > 0
      ) {
        setInfoMessage(
          `Оновлено під ${targetLoader} ${targetVersion}. Додано залежності: ${data.addedDependencies.map((d) => d.title).join(', ')}`,
        );
      }
    } catch (err) {
      if (compatReqIdRef.current === reqId) {
        setFormError(
          err instanceof Error
            ? err.message
            : 'Не вдалося перевірити сумісність модів',
        );
      }
    } finally {
      if (compatReqIdRef.current === reqId) {
        setCheckingCompatibility(false);
      }
    }
  };

  const handleVersionChange = (event) => {
    const nextVersion = event.target.value;
    hasUserSelectedVersionRef.current = true;
    setVersion(nextVersion);
    setInfoMessage('');
    runCompatibilityCheck(nextVersion, loader, mods);
  };

  const handleLoaderChange = (nextLoader) => {
    if (nextLoader === loader) return;
    setLoader(nextLoader);
    setInfoMessage('');
    runCompatibilityCheck(version, nextLoader, mods);
  };

  const handleModInputChange = (event) => {
    const nextValue = event.target.value;
    setModInput(nextValue);

    const trimmed = nextValue.trim();
    if (trimmed.length < 2 || isUrlInput(trimmed)) {
      setSearchResults([]);
      setDropdownOpen(false);
      setSearchLoading(false);
    } else {
      setSearchLoading(true);
      setDropdownOpen(true);
    }
  };

  const resolveAndAddMod = async ({ projectId, input }) => {
    setFormError('');
    setInfoMessage('');
    setResolvingMod(true);

    try {
      const token = getAuthToken();
      const response = await fetch('/api/mods/resolve', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          projectId,
          input,
          version,
          loader,
          existingIds: mods.map((m) => m.id),
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.message || 'Не вдалося додати мод');
      }

      const mainMod = data?.mod;
      const deps = Array.isArray(data?.dependencies) ? data.dependencies : [];
      if (!mainMod) {
        throw new Error('Не вдалося отримати дані мода');
      }

      if (mods.some((item) => item.id === mainMod.id)) {
        setFormError(`Мод «${mainMod.title}» вже додано до списку`);
        return;
      }

      const existingIds = new Set(mods.map((item) => item.id));
      existingIds.add(mainMod.id);
      const newDeps = deps.filter((dep) => !existingIds.has(dep.id));

      setMods((prev) => [...prev, mainMod, ...newDeps]);
      setModInput('');
      setSearchResults([]);
      setDropdownOpen(false);

      if (newDeps.length > 0) {
        setInfoMessage(
          `Автоматично додано залежності: ${newDeps.map((d) => d.title).join(', ')}`,
        );
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Не вдалося додати мод',
      );
    } finally {
      setResolvingMod(false);
    }
  };

  const handleAddMod = () => {
    setFormError('');
    const trimmed = modInput.trim();
    if (!trimmed) {
      setFormError('Введіть назву або посилання на мод');
      return;
    }
    resolveAndAddMod({ input: trimmed });
  };

  const handleModInputKeyDown = (event) => {
    if (event.key === 'Escape') {
      setDropdownOpen(false);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAddMod();
    }
  };

  const handleRemoveMod = (modId) => {
    setMods((prev) => prev.filter((mod) => mod.id !== modId));
    setFormError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Вкажіть назву збірки');
      return;
    }

    if (mods.length === 0) {
      setFormError('Додайте щонайменше один мод у збірку');
      return;
    }

    if (hasIncompatibleMods) {
      setFormError('Видаліть несумісні моди або оберіть іншу версію/модлоадер');
      return;
    }

    const payload = {
      title: trimmedTitle,
      version,
      loader,
      mods,
    };

    try {
      if (editId) {
        await updateModpack(editId, payload);
      } else {
        await createModpack(payload);
      }
      navigate('/modpacks');
    } catch {
      // Помилка відображається через apiError
    }
  };

  const activeError = formError || apiError;

  return (
    <section className={styles.card}>
      <div className={styles.header}>
        <h1 className={styles.title}>
          {editId ? 'Редагування модпаку' : 'Створення нового модпаку'}
        </h1>
        <p className={styles.subtitle}>
          Задай базові параметри, додай моди та підготуй архів для експорту.
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {activeError && (
          <div className={styles.errorBox} role="alert">
            {activeError}
          </div>
        )}

        {infoMessage && (
          <div className={styles.infoBox} role="status">
            {infoMessage}
          </div>
        )}

        <Input
          label="Назва збірки"
          placeholder="Наприклад: Medieval Vanilla+"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <Select
          label="Версія Minecraft"
          options={versionOptions}
          value={version}
          onChange={handleVersionChange}
        />

        <div className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Тип модлоадера</span>
          <div className={styles.loadersRow}>
            {LOADERS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => handleLoaderChange(item)}
                className={`${styles.loaderBtn} ${
                  loader === item ? styles.loaderActive : ''
                }`.trim()}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.fieldGroup} ref={searchWrapperRef}>
          <span className={styles.fieldLabel}>Додавання модів</span>
          <div className={styles.searchBox}>
            <div className={styles.addModRow}>
              <div className={styles.addModInput}>
                <Input
                  placeholder="Пошук на Modrinth або посилання на мод"
                  value={modInput}
                  onChange={handleModInputChange}
                  onKeyDown={handleModInputKeyDown}
                  onFocus={() => {
                    const trimmed = modInput.trim();
                    if (trimmed.length >= 2 && !isUrlInput(trimmed)) {
                      setDropdownOpen(true);
                    }
                  }}
                />
              </div>
              <Button
                variant="primary"
                size="md"
                className={styles.addBtn}
                onClick={handleAddMod}
                disabled={resolvingMod}
              >
                {resolvingMod ? 'Пошук...' : '+ Додати'}
              </Button>
            </div>

            {dropdownOpen && (
              <div className={styles.dropdown} role="listbox">
                {searchLoading ? (
                  <div className={styles.dropdownStatus}>
                    Пошук модів для {loader} {version}...
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className={styles.dropdownStatus}>
                    Нічого не знайдено для {loader} {version}
                  </div>
                ) : (
                  searchResults.map((item) => {
                    const alreadyAdded = mods.some(
                      (m) => m.projectId && m.projectId === item.projectId,
                    );
                    return (
                      <button
                        key={item.projectId}
                        type="button"
                        className={styles.dropdownItem}
                        disabled={alreadyAdded || resolvingMod}
                        onClick={() =>
                          resolveAndAddMod({ projectId: item.projectId })
                        }
                      >
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt=""
                            className={styles.modIcon}
                          />
                        ) : (
                          <span
                            className={styles.modIconFallback}
                            aria-hidden="true"
                          >
                            M
                          </span>
                        )}
                        <span className={styles.modInfo}>
                          <span className={styles.modTitle}>{item.title}</span>
                          <span className={styles.modMeta}>
                            {item.author ? `${item.author} • ` : ''}
                            {item.formattedSize}
                          </span>
                        </span>
                        <span className={styles.modRight}>
                          <span className={styles.sourceBadge}>
                            {item.source}
                          </span>
                          {alreadyAdded && (
                            <span className={styles.addedLabel}>Додано ✓</span>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
          <p className={styles.hint}>
            Підтримується пошук Modrinth та посилання з Modrinth, GitHub-релізів
            і прямі .jar файли.
          </p>
        </div>

        <div className={styles.fieldGroup}>
          <div className={styles.modsHeaderRow}>
            <span className={styles.fieldLabel}>
              Додані моди ({mods.length})
              {mods.length > 0 ? ` • ${formatModsTotalSize(mods)}` : ''}
            </span>
            {checkingCompatibility && (
              <span className={styles.checkingText}>
                Перевірка сумісності...
              </span>
            )}
          </div>
          <div className={styles.modsContainer}>
            {mods.length === 0 ? (
              <span className={styles.emptyMods}>
                Список модів порожній — додайте перший мод вище
              </span>
            ) : (
              mods.map((mod) => {
                const sizeText = formatFileSize(mod.fileSize);
                const metaText =
                  mod.compatible === false
                    ? 'Несумісний'
                    : mod.isDependency
                      ? 'Залежність'
                      : sizeText;

                const tooltipText =
                  mod.compatible === false
                    ? mod.incompatibilityReason
                    : mod.isDependency && mod.requiredBy
                      ? `Обов'язкова залежність для ${mod.requiredBy}`
                      : mod.fileName || mod.title;

                return (
                  <Chip
                    key={mod.id}
                    label={mod.title}
                    iconUrl={mod.iconUrl}
                    meta={metaText}
                    invalid={mod.compatible === false}
                    title={tooltipText}
                    onRemove={() => handleRemoveMod(mod.id)}
                  />
                );
              })
            )}
          </div>
          {hasIncompatibleMods && (
            <p className={styles.warningText}>
              Червоним позначені моди, які не підтримують {loader} {version}.
              Видаліть їх або змініть параметри збірки.
            </p>
          )}
        </div>

        <div className={styles.footerActions}>
          <Button
            variant="secondary"
            size="md"
            onClick={() => navigate('/modpacks')}
          >
            Скасувати
          </Button>
          <Button
            variant="primary"
            size="md"
            type="submit"
            disabled={loading || checkingCompatibility || resolvingMod}
          >
            {loading ? 'Збереження...' : 'Зберегти'}
          </Button>
        </div>
      </form>
    </section>
  );
}

export default BuilderForm;
