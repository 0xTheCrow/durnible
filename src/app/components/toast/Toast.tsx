import type { ReactNode } from 'react';
import React, { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Icon, IconButton, Icons } from 'folds';
import * as css from './Toast.css';

const ToastStackContext = createContext<HTMLElement | null>(null);

type ToastStackProviderProps = {
  children: ReactNode;
};

export function ToastStackProvider({ children }: ToastStackProviderProps) {
  const [toastStackElement, setToastStackElement] = useState<HTMLElement | null>(null);

  return (
    <ToastStackContext.Provider value={toastStackElement}>
      {children}
      {createPortal(
        <Box
          ref={setToastStackElement}
          className={css.ToastStack}
          direction="Column"
          alignItems="Center"
          gap="200"
          role="status"
          aria-atomic="false"
        />,
        document.body
      )}
    </ToastStackContext.Provider>
  );
}

type ToastProps = {
  icon: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  title?: string;
  onDismiss: () => void;
  dismissLabel: string;
  'data-testid'?: string;
};

export function Toast({
  icon,
  children,
  onClick,
  title,
  onDismiss,
  dismissLabel,
  'data-testid': testId,
}: ToastProps) {
  const toastStackElement = useContext(ToastStackContext);
  if (!toastStackElement) return null;

  return createPortal(
    <Box className={css.Toast} gap="100" alignItems="Center" data-testid={testId}>
      {onClick ? (
        <Box
          as="button"
          type="button"
          className={css.ToastSummaryButton}
          grow="Yes"
          gap="300"
          alignItems="Center"
          onClick={onClick}
          title={title}
        >
          {icon}
          {children}
        </Box>
      ) : (
        <Box className={css.ToastSummary} grow="Yes" gap="300" alignItems="Center" title={title}>
          {icon}
          {children}
        </Box>
      )}
      <Box shrink="No">
        <IconButton
          size="300"
          variant="Surface"
          fill="None"
          radii="300"
          onClick={onDismiss}
          aria-label={dismissLabel}
        >
          <Icon size="100" src={Icons.Cross} />
        </IconButton>
      </Box>
    </Box>,
    toastStackElement
  );
}
