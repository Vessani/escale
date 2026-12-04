/**
 * Erro de negócio com mensagem já segura pra mostrar ao usuário (pt-BR,
 * pronta pra exibir) e um código estável — substitui o roteamento por
 * comparação de string que existia em action-error.ts (MENSAGENS_SEGURAS):
 * ali, um erro de negócio só chegava ao usuário se o texto batesse
 * exatamente com uma entrada de um Set; um typo na mensagem, em qualquer um
 * dos dois lados, vazava o fallback genérico sem avisar ninguém. Aqui
 * `errorToMessage` só precisa checar `instanceof ErroDeDominio`.
 */
export class ErroDeDominio extends Error {
  readonly codigo: string
  readonly mensagemSegura: string

  constructor(codigo: string, mensagemSegura: string) {
    super(mensagemSegura)
    this.name = "ErroDeDominio"
    this.codigo = codigo
    this.mensagemSegura = mensagemSegura
  }
}

/** Sessão ausente, ou papel sem permissão pra ação — ver lib/auth-guard.ts. */
export class NaoAutorizadoError extends ErroDeDominio {
  constructor() {
    super("NAO_AUTORIZADO", "Não autorizado.")
  }
}

/** Id de viagem que não existe (ou não pertence à filial da sessão) — ver viagem.service.ts. */
export class ViagemNaoEncontradaError extends ErroDeDominio {
  constructor() {
    super("VIAGEM_NAO_ENCONTRADA", "Viagem não encontrada.")
  }
}

/** atualizarStatusViagemService exige um status explícito. */
export class StatusViagemObrigatorioError extends ErroDeDominio {
  constructor() {
    super("STATUS_VIAGEM_OBRIGATORIO", "Status de viagem é obrigatório.")
  }
}

/** Bloqueio rígido: motorista sem esse produto em produtosAutorizados — ver garantirMotoristasValidos (viagem.service.ts). */
export class MotoristaProdutoNaoAutorizadoError extends ErroDeDominio {
  constructor() {
    super("MOTORISTA_PRODUTO_NAO_AUTORIZADO", "Motorista não autorizado a carregar o produto desta viagem.")
  }
}

/**
 * Bloqueio rígido: o principal não tem integração válida (ATIVO e dentro da
 * validade) com algum cliente da viagem que exige integração — ver
 * garantirMotoristasValidos (viagem.service.ts). `clientes` já vem legível
 * ("Nome (SAP 123)").
 */
export class MotoristaSemIntegracaoError extends ErroDeDominio {
  constructor(clientes: string[]) {
    super(
      "MOTORISTA_SEM_INTEGRACAO",
      `Motorista sem integração válida com ${clientes.join(", ")}. Atualize a integração no cadastro do motorista ou escolha outro motorista.`,
    )
  }
}

/** Motorista escolhido não existe na filial da sessão (ou foi excluído) — ver garantirMotoristasValidos. */
export class MotoristaNaoEncontradoError extends ErroDeDominio {
  constructor() {
    super("MOTORISTA_NAO_ENCONTRADO", "Motorista não encontrado nesta filial.")
  }
}

/** Motorista em treinamento escolhido como principal — ver garantirMotoristasValidos. */
export class MotoristaEmTreinamentoError extends ErroDeDominio {
  constructor() {
    super("MOTORISTA_EM_TREINAMENTO", "Motorista em treinamento só pode ser alocado como acompanhante.")
  }
}

/** Enchedor (não faz viagem) escolhido como principal ou acompanhante — ver garantirMotoristasValidos. */
export class MotoristaNaoViajaError extends ErroDeDominio {
  constructor() {
    super("MOTORISTA_NAO_VIAJA", "Enchedor não faz viagem.")
  }
}

/** Cavalo+carreta já cadastrados noutro conjunto ativo da mesma filial — ver frota.service.ts. */
export class FrotaDuplicadaError extends ErroDeDominio {
  constructor() {
    super("FROTA_DUPLICADA", "Já existe um conjunto cadastrado com essa frota (cavalo/carreta).")
  }
}

/** String fora do formato YYYY-MM-DD, ou data de calendário inexistente — ver parseDataLocal. */
export class DataInvalidaError extends ErroDeDominio {
  constructor() {
    super("DATA_INVALIDA", "Data inválida.")
  }
}

/** Número de viagem já usado por outra viagem ativa da mesma filial — ver garantirNumViagemDisponivel em viagem.service.ts. */
export class NumViagemDuplicadaError extends ErroDeDominio {
  constructor() {
    super("NUM_VIAGEM_DUPLICADA", "Já existe uma viagem com este número.")
  }
}

/** Id de manutenção que não existe (ou é de outra filial / já excluída). */
export class ManutencaoNaoEncontradaError extends ErroDeDominio {
  constructor() {
    super("MANUTENCAO_NAO_ENCONTRADA", "Manutenção não encontrada.")
  }
}

/** Fim real antes do início, ou concluir/iniciar fora de ordem. */
export class ManutencaoPeriodoInvalidoError extends ErroDeDominio {
  constructor(mensagem: string) {
    super("MANUTENCAO_PERIODO_INVALIDO", mensagem)
  }
}

/** Id de filial que não existe (renomear/excluir) — ver filial.service.ts. */
export class FilialNaoEncontradaError extends ErroDeDominio {
  constructor() {
    super("FILIAL_NAO_ENCONTRADA", "Filial não encontrada.")
  }
}

/** Já existe outra filial com esse nome (sem diferenciar maiúsculas). */
export class FilialNomeRepetidoError extends ErroDeDominio {
  constructor(nome: string) {
    super("FILIAL_NOME_REPETIDO", `Já existe uma filial chamada "${nome}". Exclua ou renomeie a outra primeiro.`)
  }
}

/** Filial com dados ligados a ela não é excluída — a mensagem lista o que ainda tem. */
export class FilialEmUsoError extends ErroDeDominio {
  constructor(nome: string, itens: string[]) {
    super(
      "FILIAL_EM_USO",
      `A filial "${nome}" ainda tem ${itens.join(", ")} (contando os já excluídos no sistema). Só dá pra excluir filial vazia.`,
    )
  }
}

/** Sem nenhuma filial o sistema não tem onde operar (a torre, por exemplo, cai em erro). */
export class UltimaFilialError extends ErroDeDominio {
  constructor() {
    super("ULTIMA_FILIAL", "Não dá pra excluir a única filial cadastrada.")
  }
}
