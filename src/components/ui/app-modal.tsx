import React, { useEffect, useId } from 'react';
import { Modal, Platform, type ModalProps } from 'react-native';
import { ToastBanner, useToastOverlay } from '@/components/ui/toast';

export function AppModal({ visible, children, ...rest }: ModalProps) {
  const modalId = useId();
  const overlay = useToastOverlay();
  const isActive = visible !== false;
  const registerModal = overlay?.registerModal;
  const unregisterModal = overlay?.unregisterModal;

  useEffect(() => {
    if (Platform.OS === 'web' || !isActive || !registerModal || !unregisterModal) {
      return;
    }
    registerModal(modalId);
    return () => {
      unregisterModal(modalId);
    };
  }, [isActive, modalId, registerModal, unregisterModal]);

  return (
    <Modal visible={visible} {...rest}>
      {children}
      {Platform.OS !== 'web' && isActive && overlay?.topModalId === modalId ? (
        <ToastBanner />
      ) : null}
    </Modal>
  );
}
