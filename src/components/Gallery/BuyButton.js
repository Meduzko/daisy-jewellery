"use client";

import React, { useContext, useState } from 'react';
import { Dialog, IconButton } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import LocalMallOutlinedIcon from '@mui/icons-material/LocalMallOutlined';
import { CartContext } from '../../context/CartContext';
import { getProductSizes } from '../../actions/fetchProduct';
import SizeSelector from '../ProductPage/sizeSelector/sizeSelector';

import styles from './styles.module.css';

// variant="icon" (category page redesign): renders `children` inside an icon-only
// button labelled by `ariaLabel`; the default variant is unchanged.
export default function BuyButton({ item, showSizes, lang, variant = 'button', className = '', ariaLabel, children }) {
  const buyButtonLabel = lang === 'ru' ? 'Купить' : 'Купити';
  const cancelLabel = lang === 'ru' ? 'Отмена' : 'Скасувати';
  const confirmLabel = lang === 'ru' ? 'Добавить в корзину' : 'Додати до кошика';
  const { addToCart, setCartOpen } = useContext(CartContext);
  const [open, setOpen] = useState(false);
  const [sizes, setSizes] = useState([]);

  const handleClose = () => setOpen(false);

  const handleBtnClick = async (event) => {
    if (showSizes) {
      const fetchedSizes = await getProductSizes(item.sku);
      if (fetchedSizes == null) return; // sizes unknown (request failed): never add a ring without a size

      if (fetchedSizes.length > 0) {
        setSizes(fetchedSizes);
        setOpen(true)

        return;
      }
    }

    addToCart(item);
    setCartOpen(true);
  };


  const handleConfirmSize = () => {
    addToCart(item);
    setCartOpen(true);
    setOpen(false);
  };

  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          onClick={handleBtnClick}
          className={className}
          aria-label={ariaLabel || buyButtonLabel}
        >
          {children}
        </button>
      ) : (
        <button
          type="button"
          onClick={handleBtnClick}
          className={styles.buyButton}
        >
          <LocalMallOutlinedIcon className={styles.buyButtonIcon} />
          <span>{buyButtonLabel}</span>
        </button>
      )}

      <Dialog
        open={open}
        onClose={handleClose}
        aria-labelledby="size-dialog-title"
        className={styles.sizeDialog}
        PaperProps={{
          className: styles.dialogPaper
        }}
      >
        <div className={styles.dialogHeader}>
          <div className={styles.dialogTitleWrapper}>
            <span className={styles.dialogAccent}>◇</span>
            <h2 id="size-dialog-title" className={styles.dialogTitle}>
              Оберіть розмір
            </h2>
            <div className={styles.dialogDivider}>
              <span className={styles.dividerLine} />
            </div>
          </div>
          <IconButton 
            onClick={handleClose} 
            className={styles.dialogClose}
            aria-label="Close"
          >
            <CloseRoundedIcon />
          </IconButton>
        </div>

        <div className={styles.dialogContent}>
          <SizeSelector item={item} sizes={sizes} />
        </div>

        <div className={styles.dialogActions}>
          <button 
            onClick={handleClose} 
            className={styles.dialogCancelBtn}
          >
            {cancelLabel}
          </button>
          <button
            onClick={handleConfirmSize}
            className={styles.dialogConfirmBtn}
          >
            {confirmLabel}
          </button>
        </div>
      </Dialog>
    </>
  );
};
