async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error) message = errData.error;
    } catch (_) {
      // ignore json parse failure
    }
    throw new Error(message);
  }

  return res.json();
}

export const api = {
  getHealth: () => request('/api/health'),
  warmupOcr: (lang = 'ar') =>
    request('/api/health/ocr-warmup', {
      method: 'POST',
      body: JSON.stringify({ lang }),
    }),
  getArchiveRoot: () => request('/api/settings/archive-root'),
  setArchiveRoot: (archiveRoot) =>
    request('/api/settings/archive-root', {
      method: 'PUT',
      body: JSON.stringify({ archiveRoot }),
    }),
  browseDirectory: (dirPath = '') =>
    request(`/api/settings/browse?path=${encodeURIComponent(dirPath)}`),
  getProjects: () => request('/api/projects'),
  getProjectFields: (project) =>
    request(`/api/projects/${encodeURIComponent(project)}/fields`),
  saveProjectFields: (project, fields) =>
    request(`/api/projects/${encodeURIComponent(project)}/fields`, {
      method: 'PUT',
      body: JSON.stringify({ fields }),
    }),
  copyProjectFields: (targetProject, sourceProject) =>
    request(`/api/projects/${encodeURIComponent(targetProject)}/fields/copy`, {
      method: 'POST',
      body: JSON.stringify({ sourceProject }),
    }),
  getFilms: (project) =>
    request(`/api/projects/${encodeURIComponent(project)}/films`),
  getFilmChapters: (project, filmId) =>
    request(`/api/projects/${encodeURIComponent(project)}/films/${filmId}/chapters`),
  saveChapterEntry: (project, filmId, chapterIndex, payload) =>
    request(
      `/api/projects/${encodeURIComponent(project)}/films/${filmId}/chapters/${chapterIndex}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  ocrRegion: (payload) =>
    request('/api/ocr/region', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  submitOcrJob: (payload) =>
    request('/api/ocr/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getOcrJobStatus: (jobId) =>
    request(`/api/ocr/jobs/${encodeURIComponent(jobId)}`),
  cancelOcrJob: (jobId) =>
    request(`/api/ocr/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
    }),
  getExportPreview: (project, filmId = null, includeDrafts = true) => {
    const params = new URLSearchParams({
      preview: '1',
      includeDrafts: String(includeDrafts),
    });
    if (filmId !== null && filmId !== undefined) {
      params.set('filmId', String(filmId));
    }
    return request(`/api/projects/${encodeURIComponent(project)}/export?${params.toString()}`);
  },
  getExportDownloadUrl: (project, filmId = null, includeDrafts = true) => {
    const params = new URLSearchParams({
      includeDrafts: String(includeDrafts),
    });
    if (filmId !== null && filmId !== undefined) {
      params.set('filmId', String(filmId));
    }
    return `/api/projects/${encodeURIComponent(project)}/export?${params.toString()}`;
  },
};
