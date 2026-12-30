import { createFileRoute } from "@tanstack/react-router";
import { LegalDocument } from "@/components/app/LegalDocument";

export const Route = createFileRoute("/termos")({
  head: () => ({ meta: [{ title: "Termos de Uso — Discovery" }] }),
  component: () => (
    <LegalDocument
      title="Termos de Uso"
      sections={[
        { heading: "1. O serviço", body: ["O Discovery é uma ferramenta de planejamento financeiro familiar. Ele não é uma instituição financeira e não realiza pagamentos nem movimentações bancárias."] },
        { heading: "2. Conta e acesso", body: ["Você é responsável pela segurança da sua senha e pelos dados informados. Cada conta corresponde a uma família e só deve ser usada por pessoas autorizadas por ela."] },
        { heading: "3. Dados e projeções", body: ["As projeções e simulações são estimativas baseadas nos dados que você informa. Não substituem orientação profissional e não representam saldo bancário real."] },
        { heading: "4. Cancelamento", body: ["Você pode encerrar a conta a qualquer momento. Seus dados serão removidos conforme a Política de Privacidade."] },
      ]}
    />
  ),
});
