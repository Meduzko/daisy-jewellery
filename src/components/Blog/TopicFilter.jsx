'use client';

import { useState } from 'react';
import styles from './Blog.module.css';

/**
 * Topic chips of the blog listing. Every article stays in the HTML (crawlable); choosing a topic only
 * hides cards of other topics (CSS on data-filter / data-topic, see Blog.module.css).
 */
export default function TopicFilter({ topics, label, children }) {
  const [active, setActive] = useState('all');
  return (
    <div className={styles.filterable} data-filter={active}>
      <div className={styles.topics} role="group" aria-label={label}>
        {topics.map((t) => (
          <button
            key={t.key}
            type="button"
            className={styles.topic}
            aria-pressed={active === t.key}
            onClick={() => setActive(t.key)}
          >
            {t.label} <sup>{t.count}</sup>
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
