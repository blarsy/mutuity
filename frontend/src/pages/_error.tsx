import * as Sentry from "@sentry/nextjs";
import NextError, { type ErrorProps } from "next/error";
import type { NextPageContext } from "next";
import Head from "next/head";
import { useTranslation } from "react-i18next";

export default function ErrorPage(props: ErrorProps) {
  const { t } = useTranslation("pageTitles");
  const label = t(props.statusCode === 404 ? "notFound" : "error");
  return <><NextError statusCode={props.statusCode} /><Head><title>{`${label} | Tope-là`}</title></Head></>;
}

ErrorPage.getInitialProps = async (context: NextPageContext) => {
  await Sentry.captureUnderscoreErrorException(context);
  return NextError.getInitialProps(context);
};