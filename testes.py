
import unittest
from unittest.mock import patch, MagicMock

from core.brain import Brain
from core.chat_session import ChatSession
from core.memory.models import Memory


class TestAprendizadoBrain(unittest.TestCase):

    def setUp(self):
        self.brain = Brain()
        self.sessao = ChatSession("teste_aprendizado")

        self.memoria = Memory(
            content="O usuário desenvolve a PYXIE em Python.",
            category="project",
            origin="conversation",
            confidence=0.95,
            importance=4,
            tags=["pyxie", "python"],
        )

        self.memorias = [self.memoria]

        self.entrada = "Estou desenvolvendo a PYXIE em Python."
        self.resposta = "Entendi! A PYXIE é seu projeto em Python."

    def executar(
        self,
        relacao,
        related_memory_id=None,
        restrito=False,
    ):
        self.sessao.restrito = restrito

        decisao = {
            "relation": relacao,
            "related_memory_id": related_memory_id,
        }

        with patch(
            "core.brain.learner.analisar_conversa",
            return_value={"memorias": self.memorias},
        ) as learner_mock, patch(
            "core.brain.manager.analisar_memoria",
            return_value=decisao,
        ), patch(
            "core.brain.storage.salvar"
        ) as salvar_mock, patch(
            "core.brain.storage.substituir"
        ) as substituir_mock:

            resultado = self.brain._aprender_memorias(
                self.entrada,
                self.resposta,
                self.sessao,
            )

        return resultado, learner_mock, salvar_mock, substituir_mock

    def test_new_salva_memoria(self):
        resultado, _, salvar, substituir = self.executar("NEW")

        self.assertEqual(resultado["salvas"], 1)
        salvar.assert_called_once_with(self.memoria)
        substituir.assert_not_called()

    def test_duplicate_nao_salva(self):
        resultado, _, salvar, substituir = self.executar("DUPLICATE")

        self.assertEqual(resultado["duplicadas"], 1)
        salvar.assert_not_called()
        substituir.assert_not_called()

    def test_complement_salva_nova_memoria(self):
        resultado, _, salvar, substituir = self.executar("COMPLEMENT")

        self.assertEqual(resultado["complementares"], 1)
        salvar.assert_called_once_with(self.memoria)
        substituir.assert_not_called()

    def test_update_substitui_memoria(self):
        resultado, _, salvar, substituir = self.executar(
            "UPDATE",
            related_memory_id="id-memoria-antiga",
        )

        self.assertEqual(resultado["atualizadas"], 1)
        substituir.assert_called_once_with(
            "id-memoria-antiga",
            self.memoria,
        )
        salvar.assert_not_called()

    def test_contradiction_nao_altera_memoria(self):
        resultado, _, salvar, substituir = self.executar("CONTRADICTION")

        self.assertEqual(resultado["contradicoes"], 1)
        salvar.assert_not_called()
        substituir.assert_not_called()

    def test_irrelevant_descarta_memoria(self):
        resultado, _, salvar, substituir = self.executar("IRRELEVANT")

        self.assertEqual(resultado["irrelevantes"], 1)
        salvar.assert_not_called()
        substituir.assert_not_called()

    def test_update_sem_id_registra_erro(self):
        resultado, _, salvar, substituir = self.executar("UPDATE")

        self.assertEqual(resultado["erros"], 1)
        substituir.assert_not_called()
        salvar.assert_not_called()

    def test_sessao_restrita_nao_extrai(self):
        resultado, learner, salvar, substituir = self.executar(
            "NEW",
            restrito=True,
        )

        self.assertEqual(resultado["extraidas"], 0)
        learner.assert_not_called()
        salvar.assert_not_called()
        substituir.assert_not_called()

    def test_falha_no_learner_nao_interrompe(self):
        with patch(
            "core.brain.learner.analisar_conversa",
            side_effect=RuntimeError("Cloudflare indisponível"),
        ):
            resultado = self.brain._aprender_memorias(
                self.entrada,
                self.resposta,
                self.sessao,
            )

        self.assertEqual(resultado["erros"], 1)
        self.assertEqual(resultado["salvas"], 0)

    def test_falha_no_storage_nao_interrompe(self):
        with patch(
            "core.brain.learner.analisar_conversa",
            return_value={"memorias": self.memorias},
        ), patch(
            "core.brain.manager.analisar_memoria",
            return_value={
                "relation": "NEW",
                "related_memory_id": None,
            },
        ), patch(
            "core.brain.storage.salvar",
            side_effect=RuntimeError("Falha no banco"),
        ):
            resultado = self.brain._aprender_memorias(
                self.entrada,
                self.resposta,
                self.sessao,
            )

        self.assertEqual(resultado["erros"], 1)
        self.assertEqual(resultado["salvas"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
